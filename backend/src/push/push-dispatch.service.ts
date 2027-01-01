import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { NotificationCategory } from '@prisma/client';
import type { PushDelivery, PushSubscription } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PushPreferencesView, PushService } from './push.service';

/** Rows claimed per sweep. Well above realistic per-minute due volume. */
const CLAIM_BATCH = 200;
/** Held rows older than this are never delivered — stale reminders must not buzz. */
const STALE_AFTER_MS = 24 * 60 * 60 * 1000;

export interface PushDispatchSummary {
  claimed: number;
  /** Actual push messages sent (single deliveries + digest rows). */
  sent: number;
  failed: number;
  pruned: number;
  skipped: number;
  /** Rows put back to HELD (quiet hours / daily cap / subscription missing is PRUNED). */
  held: number;
  digests: number;
}

/**
 * Minute-level push queue drain.
 *
 * 1. Atomically claim due HELD rows one by one (CAS updateMany on
 *    state=HELD). Two overlapping sweeps can race the findMany, but only one
 *    wins each row's CAS, so a delivery is never dispatched twice.
 * 2. Group the claimed rows by user+subscription. A lone due delivery sends
 *    its original payload. Two or more due for the same user+subscription
 *    coalesce into ONE DIGEST push with its own delivery row + clickToken;
 *    constituent rows become SENT (or FAILED/PRUNED with the digest) and
 *    point at it via digestDeliveryId.
 * 3. Re-check everything at dispatch time: stale (>24h), resolved linked
 *    Notification, member mutes, device category opt-in, quiet hours, and the
 *    non-urgent daily cap (digests are always treated as one non-urgent send).
 */
@Injectable()
export class PushDispatchService {
  private readonly logger = new Logger(PushDispatchService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly push: PushService,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE, { name: 'push-dispatch' })
  async sweep(): Promise<void> {
    try {
      const summary = await this.dispatchDue();
      if (summary.claimed > 0) {
        this.logger.debug(
          `push dispatch: claimed=${summary.claimed} sent=${summary.sent} failed=${summary.failed} pruned=${summary.pruned} skipped=${summary.skipped} held=${summary.held} digests=${summary.digests}`,
        );
      }
    } catch (err) {
      this.logger.error(
        `push dispatch sweep failed: ${err instanceof Error ? err.message : err}`,
      );
    }
  }

  /** Public for tests / manual drains. `now` is injectable for determinism. */
  async dispatchDue(now: Date = new Date()): Promise<PushDispatchSummary> {
    const summary: PushDispatchSummary = {
      claimed: 0,
      sent: 0,
      failed: 0,
      pruned: 0,
      skipped: 0,
      held: 0,
      digests: 0,
    };

    const due = await this.prisma.pushDelivery.findMany({
      where: { state: 'HELD', dueAt: { lte: now } },
      orderBy: [{ dueAt: 'asc' }, { createdAt: 'asc' }],
      take: CLAIM_BATCH,
    });
    if (due.length === 0) return summary;

    // Claim atomically per row. The loser of an overlapping sweep skips it.
    const claimed: PushDelivery[] = [];
    for (const row of due) {
      const claim = await this.prisma.pushDelivery.updateMany({
        where: { id: row.id, state: 'HELD' },
        data: { state: 'PROCESSING' },
      });
      if (claim.count === 1) claimed.push(row);
    }
    summary.claimed = claimed.length;
    if (claimed.length === 0) return summary;

    const subIds = Array.from(
      new Set(
        claimed
          .map((r) => r.subscriptionId)
          .filter((id): id is string => !!id),
      ),
    );
    const notificationIds = Array.from(
      new Set(
        claimed
          .map((r) => r.notificationId)
          .filter((id): id is string => !!id),
      ),
    );
    const userIds = Array.from(new Set(claimed.map((r) => r.userId)));

    const [subs, notifications, users] = await Promise.all([
      subIds.length
        ? this.prisma.pushSubscription.findMany({
            where: { id: { in: subIds } },
          })
        : Promise.resolve([] as PushSubscription[]),
      notificationIds.length
        ? this.prisma.notification.findMany({
            where: { id: { in: notificationIds } },
            select: { id: true, resolvedAt: true },
          })
        : Promise.resolve([] as { id: string; resolvedAt: Date | null }[]),
      userIds.length
        ? this.prisma.user.findMany({
            where: { id: { in: userIds } },
            select: { id: true, preferredLocale: true },
          })
        : Promise.resolve([] as { id: string; preferredLocale: string | null }[]),
    ]);

    const subById = new Map(subs.map((sub) => [sub.id, sub]));
    const notificationById = new Map(
      notifications.map((n) => [n.id, n.resolvedAt]),
    );
    const localeByUser = new Map(
      users.map((u) => [u.id, u.preferredLocale]),
    );
    const prefsByUser = new Map<string, PushPreferencesView>();
    const prefsFor = async (userId: string): Promise<PushPreferencesView> => {
      let prefs = prefsByUser.get(userId);
      if (!prefs) {
        prefs = await this.push.getPreferences(userId);
        prefsByUser.set(userId, prefs);
      }
      return prefs;
    };

    // Group by user+subscription, preserving dueAt/createdAt order.
    const groups = new Map<string, PushDelivery[]>();
    for (const row of claimed) {
      const key = `${row.userId}::${row.subscriptionId ?? ''}`;
      const existing = groups.get(key);
      if (existing) existing.push(row);
      else groups.set(key, [row]);
    }

    const staleBefore = now.getTime() - STALE_AFTER_MS;

    for (const rows of groups.values()) {
      try {
        const userId = rows[0].userId;
        const prefs = await prefsFor(userId);
        const locale = localeByUser.get(userId) ?? null;
        const active: PushDelivery[] = [];

        for (const row of rows) {
          // Never buzz an expired reminder.
          if (row.createdAt.getTime() < staleBefore) {
            await this.finishWithoutSend(row.id, 'SKIPPED', 'stale');
            summary.skipped += 1;
            continue;
          }
          // The linked inbox row was resolved (actioned or dismissed) before
          // this held push got its turn.
          if (row.notificationId) {
            const resolvedAt = notificationById.get(row.notificationId);
            if (resolvedAt === undefined || resolvedAt !== null) {
              await this.finishWithoutSend(
                row.id,
                'SKIPPED',
                'notification_resolved',
              );
              summary.skipped += 1;
              continue;
            }
          }
          // Member-level mute can have been switched on while the row was held.
          if (prefs.mutedCategories.includes(row.category)) {
            await this.finishWithoutSend(row.id, 'SKIPPED', 'muted_category');
            summary.skipped += 1;
            continue;
          }
          const sub = row.subscriptionId
            ? subById.get(row.subscriptionId)
            : undefined;
          if (!sub) {
            await this.finishWithoutSend(
              row.id,
              'PRUNED',
              'subscription_missing',
            );
            summary.pruned += 1;
            continue;
          }
          // Device-level category opt-in can also have changed. This is the
          // PushSubscription array only; member mutes live in PushPreference.
          if (!sub.category.includes(row.category)) {
            await this.finishWithoutSend(
              row.id,
              'SKIPPED',
              'subscription_category_disabled',
            );
            summary.skipped += 1;
            continue;
          }
          active.push(row);
        }
        if (active.length === 0) continue;

        // Quiet hours hold ALL remaining rows, including urgent ones. Use the
        // shared gate with urgent=true so only mute/quiet are considered here.
        const quietDecision = this.push.decidePush({
          preferences: prefs,
          category: active[0].category,
          urgent: true,
          sentNonUrgentLast24h: 0,
          at: now,
        });
        if (quietDecision.action === 'hold') {
          await this.holdRows(active, quietDecision.dueAt, quietDecision.reason);
          summary.held += active.length;
          continue;
        }
        if (quietDecision.action === 'skip') {
          for (const row of active) {
            await this.finishWithoutSend(row.id, 'SKIPPED', 'muted_category');
            summary.skipped += 1;
          }
          continue;
        }

        if (active.length === 1) {
          const row = active[0];
          const sentLast24h = row.urgent
            ? 0
            : await this.push.countRecentNonUrgentSends(userId, now);
          const decision = this.push.decidePush({
            preferences: prefs,
            category: row.category,
            urgent: row.urgent,
            sentNonUrgentLast24h: sentLast24h,
            at: now,
          });
          if (decision.action === 'hold') {
            await this.holdRows([row], decision.dueAt, decision.reason);
            summary.held += 1;
            continue;
          }
          if (decision.action === 'skip') {
            await this.finishWithoutSend(row.id, 'SKIPPED', 'muted_category');
            summary.skipped += 1;
            continue;
          }
          const sub = subById.get(row.subscriptionId!)!;
          try {
            const outcome = await this.push.attemptDelivery(
              row,
              sub,
              this.push.buildDeliveryPayload(row),
              now,
            );
            this.recordOutcome(summary, outcome.state, false);
          } catch (err) {
            this.logger.warn(
              `push delivery ${row.id} failed: ${
                err instanceof Error ? err.message : err
              }`,
            );
            summary.failed += 1;
          }
          continue;
        }

        // Multiple due for the same user+subscription → ONE digest push.
        // Always treated as one non-urgent send for the cap, even when some
        // constituents were urgent.
        const digestCategory = this.mostCommonCategory(active);
        const sentLast24h = await this.push.countRecentNonUrgentSends(
          userId,
          now,
        );
        const digestDecision = this.push.decidePush({
          preferences: prefs,
          category: digestCategory,
          urgent: false,
          sentNonUrgentLast24h: sentLast24h,
          at: now,
        });
        if (digestDecision.action === 'hold') {
          await this.holdRows(
            active,
            digestDecision.dueAt,
            digestDecision.reason,
          );
          summary.held += active.length;
          continue;
        }
        if (digestDecision.action === 'skip') {
          for (const row of active) {
            await this.finishWithoutSend(row.id, 'SKIPPED', 'muted_category');
            summary.skipped += 1;
          }
          continue;
        }

        const sub = subById.get(active[0].subscriptionId!)!;
        const copy = this.digestCopy(active.length, locale);
        const clickToken = this.push.createClickToken();
        let digest: PushDelivery;
        try {
          digest = await this.prisma.pushDelivery.create({
            data: {
              userId,
              subscriptionId: sub.id,
              notificationId: null,
              kind: 'DIGEST',
              category: digestCategory,
              title: copy.title,
              body: copy.body,
              url: '/notifications',
              tag: `digest:${userId}`,
              urgent: false,
              state: 'PROCESSING',
              dueAt: null,
              clickToken,
            },
          });
        } catch (err) {
          this.logger.warn(
            `digest row create failed for user ${userId}: ${
              err instanceof Error ? err.message : err
            }`,
          );
          await this.finishRows(
            active.map((r) => r.id),
            'FAILED',
            'digest_create_failed',
          );
          summary.failed += 1;
          continue;
        }

        try {
          const outcome = await this.push.attemptDelivery(
            digest,
            sub,
            this.push.buildDeliveryPayload(digest),
            now,
          );
          await this.linkDigestConstituents(active, digest.id, outcome, now);
          this.recordOutcome(summary, outcome.state, true);
        } catch (err) {
          this.logger.warn(
            `digest delivery ${digest.id} failed: ${
              err instanceof Error ? err.message : err
            }`,
          );
          summary.failed += 1;
        }
      } catch (err) {
        // One bad subscription/user group must not stop the sweep.
        this.logger.warn(
          `push dispatch group failed for user ${rows[0]?.userId}: ${
            err instanceof Error ? err.message : err
          }`,
        );
      }
    }

    return summary;
  }

  private recordOutcome(
    summary: PushDispatchSummary,
    state: 'SENT' | 'FAILED' | 'PRUNED',
    isDigest: boolean,
  ): void {
    if (state === 'SENT') {
      summary.sent += 1;
      if (isDigest) summary.digests += 1;
    } else if (state === 'FAILED') {
      summary.failed += 1;
    } else {
      summary.pruned += 1;
    }
  }

  private mostCommonCategory(rows: PushDelivery[]): NotificationCategory {
    const counts = new Map<NotificationCategory, number>();
    for (const row of rows) {
      counts.set(row.category, (counts.get(row.category) ?? 0) + 1);
    }
    let best = rows[0].category;
    let bestCount = 0;
    for (const row of rows) {
      const count = counts.get(row.category) ?? 0;
      if (count > bestCount) {
        best = row.category;
        bestCount = count;
      }
    }
    return best;
  }

  private digestCopy(
    count: number,
    preferredLocale: string | null,
  ): { title: string; body: string } {
    const afrikaans = (preferredLocale ?? '').toLowerCase().startsWith('af');
    return afrikaans
      ? {
          title: `${count} opdaterings terwyl jy weg was`,
          body: 'Tik om te sien wat jy gemis het.',
        }
      : {
          title: `${count} updates while you were away`,
          body: 'Tap to see what you missed.',
        };
  }

  private async holdRows(
    rows: PushDelivery[],
    dueAt: Date,
    reason: string,
  ): Promise<void> {
    await this.prisma.pushDelivery.updateMany({
      where: { id: { in: rows.map((r) => r.id) }, state: 'PROCESSING' },
      data: { state: 'HELD', dueAt, lastError: reason },
    });
  }

  private async finishWithoutSend(
    id: string,
    state: 'SKIPPED' | 'PRUNED',
    reason: string,
  ): Promise<void> {
    await this.prisma.pushDelivery.updateMany({
      where: { id, state: 'PROCESSING' },
      data: { state, lastError: reason },
    });
  }

  private async finishRows(
    ids: string[],
    state: 'FAILED' | 'SKIPPED',
    reason: string,
  ): Promise<void> {
    await this.prisma.pushDelivery.updateMany({
      where: { id: { in: ids }, state: 'PROCESSING' },
      data: { state, lastError: reason },
    });
  }

  private async linkDigestConstituents(
    active: PushDelivery[],
    digestId: string,
    outcome: { state: 'SENT' | 'FAILED' | 'PRUNED'; lastError?: string },
    now: Date,
  ): Promise<void> {
    await this.prisma.pushDelivery.updateMany({
      where: { id: { in: active.map((r) => r.id) }, state: 'PROCESSING' },
      data: {
        state: outcome.state,
        digestDeliveryId: digestId,
        sentAt: outcome.state === 'SENT' ? now : null,
        lastError:
          outcome.state === 'SENT'
            ? null
            : outcome.lastError ?? `digest_${outcome.state.toLowerCase()}`,
      },
    });
  }
}
