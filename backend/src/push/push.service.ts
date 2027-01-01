import { BadRequestException, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Agent } from 'https';
import { randomBytes } from 'crypto';
import * as webpush from 'web-push';
import { NotificationCategory } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SUPPORT_EMAIL } from '../common/brand';
import {
  DEFAULT_PUSH_PREFERENCES,
  PUSH_DAILY_CAP_MAX,
  PushPolicyDecision,
  PushPolicyInput,
  evaluatePushPolicy,
  isNotificationCategory,
  isValidIanaTimeZone,
  isValidMinuteOfDay,
} from './push-policy';

/**
 * Push notification gate + transport — wraps the `web-push` library.
 *
 * Every member push caller goes through sendToUser() (NotificationsService
 * persist(), the confirm-receipt reminder, wishlist alerts, saved searches and
 * the (unused) broadcast helper). sendToUser is the single policy gate:
 *
 *   1. get-or-create the member's PushPreference
 *   2. mute   → one SKIPPED PushDelivery row, no send, no SMS side-effects
 *   3. quiet  → one HELD row per matching subscription, dueAt = next local
 *               quiet end (all pushes, including urgent)
 *   4. cap    → non-urgent only: one HELD row per subscription, dueAt = next
 *               local midnight pushed out of quiet hours
 *   5. allowed now → one PROCESSING row per subscription, attempted
 *                    immediately and recorded SENT / FAILED / PRUNED
 *
 * Delayed rows are drained by PushDispatchService's minute cron. The
 * PushSubscription.category array is deliberately NOT changed by mutes or
 * quiet hours: hasActiveSubscription() / pushEnabledFor() still drive the SMS
 * fallback, and a muted or quiet member must never fall back to SMS.
 *
 * VAPID keys must be set in env:
 *   VAPID_PUBLIC_KEY  — also exposed to the frontend as
 *                       NEXT_PUBLIC_VAPID_PUBLIC_KEY
 *   VAPID_PRIVATE_KEY — server-only
 *   VAPID_SUBJECT     — mailto: URL identifying us to push gateways
 *
 * If keys are absent, sendToUser degrades to a no-op (logs once, never
 * throws), matching the rest of the platform's optional external deps.
 */
@Injectable()
export class PushService implements OnModuleInit {
  private readonly logger = new Logger(PushService.name);
  private vapidConfigured = false;
  /**
   * Apple's push edge intermittently black-holes IPv6 from this box: the
   * connection sits until ETIMEDOUT, even though the same request over IPv4
   * answers in under a second. Force IPv4 for Apple only; FCM is happy on
   * either family and keeps the default agent.
   */
  private readonly appleAgent = new Agent({ family: 4, keepAlive: true });

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    const pub = process.env.VAPID_PUBLIC_KEY;
    const priv = process.env.VAPID_PRIVATE_KEY;
    const subject = process.env.VAPID_SUBJECT ?? `mailto:${SUPPORT_EMAIL}`;
    if (!pub || !priv) {
      this.logger.warn(
        'VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY missing — push notifications disabled. The inbox + email + SMS still work; push sends become silent no-ops.',
      );
      return;
    }
    webpush.setVapidDetails(subject, pub, priv);
    this.vapidConfigured = true;
    this.logger.log('Push notifications enabled (VAPID configured).');
  }

  /** True when the service is ready to send. Read by the frontend
   * via GET /push/vapid-public-key — if the backend isn't configured
   * we hide the opt-in UI entirely. */
  isReady(): boolean {
    return this.vapidConfigured;
  }

  /** Public key for the browser to use when calling
   * pushManager.subscribe(). Identical to env VAPID_PUBLIC_KEY but
   * exposed via API so the frontend doesn't need its own env var. */
  getPublicKey(): string | null {
    return process.env.VAPID_PUBLIC_KEY ?? null;
  }

  /** Persist a new subscription. Upserts on the endpoint so a device
   * that re-subscribes (e.g. after clearing site data) replaces the
   * stale row instead of stacking duplicates. When the caller supplies its
   * IANA timezone, that is saved on the member's PushPreference (get-or-
   * create); older clients / the SW resubscribe flow omit it and keep the
   * existing preference untouched. */
  async subscribe(
    userId: string,
    input: {
      endpoint: string;
      p256dh: string;
      auth: string;
      userAgent?: string;
      categories?: NotificationCategory[];
      timezone?: string;
    },
  ): Promise<{ subscribed: boolean }> {
    if (
      input.timezone !== undefined &&
      !isValidIanaTimeZone(input.timezone)
    ) {
      throw new BadRequestException('timezone must be a valid IANA time zone');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });
    if (!user) return { subscribed: false };

    await this.prisma.pushSubscription.upsert({
      where: { endpoint: input.endpoint },
      create: {
        userId: user.id,
        endpoint: input.endpoint,
        p256dh: input.p256dh,
        auth: input.auth,
        userAgent: input.userAgent ?? null,
        category: input.categories ?? ['BUYER', 'SELLER', 'ACCOUNT'],
      },
      update: {
        // Re-bind to current user (in case the device used to belong
        // to a different account). Refresh the keys (the browser
        // may have rotated them). PushSubscription.category semantics are
        // unchanged; member-level mutes live in PushPreference.
        userId: user.id,
        p256dh: input.p256dh,
        auth: input.auth,
        userAgent: input.userAgent ?? null,
        category: input.categories ?? ['BUYER', 'SELLER', 'ACCOUNT'],
      },
    });

    if (input.timezone !== undefined) {
      await this.prisma.pushPreference.upsert({
        where: { userId: user.id },
        create: this.defaultPreferenceCreate(user.id, input.timezone),
        update: { timezone: input.timezone },
      });
    }
    return { subscribed: true };
  }

  /** Unsubscribe a single endpoint. Called when the user disables
   * push in the UI — also fires when the browser auto-unsubscribes
   * (we get a 410 on a send and clean up there). */
  async unsubscribe(
    userId: string,
    endpoint: string,
  ): Promise<{ removed: boolean }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });
    if (!user) return { removed: false };
    const deleted = await this.prisma.pushSubscription
      .deleteMany({
        where: { endpoint, userId: user.id },
      })
      .catch(() => ({ count: 0 }));
    return { removed: deleted.count > 0 };
  }

  /** Has the current user opted in on at least one device? Drives
   * the UI's "Enabled" vs "Enable" pill. */
  async hasAnySubscription(userId: string): Promise<boolean> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });
    if (!user) return false;
    const count = await this.prisma.pushSubscription.count({
      where: { userId: user.id },
    });
    return count > 0;
  }

  /** True when at least one device is subscribed for this category. Used by the
   *  confirm-receipt ladder to decide whether the buyer needs the SMS fallback:
   *  no push subscription means the 12h reminder must go out by SMS.
   *
   *  ⚠️ Deliberately ignores PushPreference (mutes, quiet hours, daily cap).
   *  Those are push-only settings; they must never change this answer or make
   *  the ladder send a fallback SMS. */
  async hasActiveSubscription(
    userId: string,
    category: NotificationCategory,
  ): Promise<boolean> {
    const count = await this.prisma.pushSubscription.count({
      where: { userId, category: { has: category } },
    });
    return count > 0;
  }

  // ─── Preferences ───────────────────────────────────────────────────

  private defaultPreferenceCreate(userId: string, timezone?: string) {
    return {
      userId,
      timezone: timezone ?? DEFAULT_PUSH_PREFERENCES.timezone,
      quietHoursEnabled: DEFAULT_PUSH_PREFERENCES.quietHoursEnabled,
      quietStartMinute: DEFAULT_PUSH_PREFERENCES.quietStartMinute,
      quietEndMinute: DEFAULT_PUSH_PREFERENCES.quietEndMinute,
      dailyCap: DEFAULT_PUSH_PREFERENCES.dailyCap,
      mutedCategories: [...DEFAULT_PUSH_PREFERENCES.mutedCategories],
    };
  }

  private viewFromPreference(row: {
    timezone: string;
    quietHoursEnabled: boolean;
    quietStartMinute: number;
    quietEndMinute: number;
    dailyCap: number;
    mutedCategories: NotificationCategory[];
  }): PushPreferencesView {
    return {
      timezone: row.timezone,
      quietHoursEnabled: row.quietHoursEnabled,
      quietStartMinute: row.quietStartMinute,
      quietEndMinute: row.quietEndMinute,
      dailyCap: row.dailyCap,
      mutedCategories: [...row.mutedCategories],
    };
  }

  /** Get-or-create the member's push preferences with product defaults. */
  async getPreferences(userId: string): Promise<PushPreferencesView> {
    const row = await this.prisma.pushPreference.upsert({
      where: { userId },
      create: this.defaultPreferenceCreate(userId),
      update: {},
    });
    return this.viewFromPreference(row);
  }

  /**
   * Apply a full or partial preference update. Validates again even though the
   * DTO already does, so internal callers get the same 400 on bad input.
   */
  async updatePreferences(
    userId: string,
    patch: PushPreferencesPatch,
  ): Promise<PushPreferencesView> {
    const data: {
      timezone?: string;
      quietHoursEnabled?: boolean;
      quietStartMinute?: number;
      quietEndMinute?: number;
      dailyCap?: number;
      mutedCategories?: NotificationCategory[];
    } = {};

    if (patch.timezone !== undefined) {
      if (!isValidIanaTimeZone(patch.timezone)) {
        throw new BadRequestException('timezone must be a valid IANA time zone');
      }
      data.timezone = patch.timezone;
    }
    if (patch.quietHoursEnabled !== undefined) {
      if (typeof patch.quietHoursEnabled !== 'boolean') {
        throw new BadRequestException('quietHoursEnabled must be a boolean');
      }
      data.quietHoursEnabled = patch.quietHoursEnabled;
    }
    if (patch.quietStartMinute !== undefined) {
      if (!isValidMinuteOfDay(patch.quietStartMinute)) {
        throw new BadRequestException(
          'quietStartMinute must be an integer between 0 and 1439',
        );
      }
      data.quietStartMinute = patch.quietStartMinute;
    }
    if (patch.quietEndMinute !== undefined) {
      if (!isValidMinuteOfDay(patch.quietEndMinute)) {
        throw new BadRequestException(
          'quietEndMinute must be an integer between 0 and 1439',
        );
      }
      data.quietEndMinute = patch.quietEndMinute;
    }
    if (patch.dailyCap !== undefined) {
      if (
        typeof patch.dailyCap !== 'number' ||
        !Number.isInteger(patch.dailyCap) ||
        patch.dailyCap < 0 ||
        patch.dailyCap > PUSH_DAILY_CAP_MAX
      ) {
        throw new BadRequestException(
          `dailyCap must be an integer between 0 and ${PUSH_DAILY_CAP_MAX}`,
        );
      }
      data.dailyCap = patch.dailyCap;
    }
    if (patch.mutedCategories !== undefined) {
      if (
        !Array.isArray(patch.mutedCategories) ||
        patch.mutedCategories.some((c) => !isNotificationCategory(c))
      ) {
        throw new BadRequestException(
          'mutedCategories must be a subset of BUYER, SELLER, ACCOUNT',
        );
      }
      // Deduplicate while preserving the caller's order.
      data.mutedCategories = Array.from(new Set(patch.mutedCategories));
    }

    const saved = await this.prisma.pushPreference.upsert({
      where: { userId },
      create: { ...this.defaultPreferenceCreate(userId), ...data },
      update: data,
    });
    return this.viewFromPreference(saved);
  }

  // ─── Policy gate ───────────────────────────────────────────────────

  /** The one policy decision function. Both sendToUser (enqueue) and
   *  PushDispatchService (dispatch) call this wrapper so they cannot drift. */
  decidePush(input: PushPolicyInput): PushPolicyDecision {
    return evaluatePushPolicy(input);
  }

  /**
   * SENT non-urgent push MESSAGES in the trailing 24h for a member.
   * Constituent rows of a digest are SENT but carry digestDeliveryId; they are
   * excluded so a coalesced digest counts as exactly one send.
   */
  async countRecentNonUrgentSends(
    userId: string,
    at: Date = new Date(),
  ): Promise<number> {
    const since = new Date(at.getTime() - 24 * 60 * 60 * 1000);
    return this.prisma.pushDelivery.count({
      where: {
        userId,
        state: 'SENT',
        urgent: false,
        digestDeliveryId: null,
        sentAt: { gte: since, lte: at },
      },
    });
  }

  // ─── Click tracking / payload ──────────────────────────────────────

  createClickToken(): string {
    // URL-safe, unguessable, no PII. 24 random bytes → 32 base64url chars.
    return randomBytes(24).toString('base64url');
  }

  /**
   * Public /api origin used for absolute click links. Reuses the existing
   * payment-notify convention: PUBLIC_API_URL when set, else FRONTEND_URL +
   * '/api', else localhost for local dev.
   */
  publicApiBase(): string {
    const explicit = process.env.PUBLIC_API_URL?.trim();
    if (explicit) return explicit.replace(/\/+$/, '');
    const frontend = process.env.FRONTEND_URL?.trim();
    if (frontend) return `${frontend.replace(/\/+$/, '')}/api`;
    return 'http://localhost:3000/api';
  }

  buildClickUrl(token: string): string {
    return `${this.publicApiBase()}/push/click/${encodeURIComponent(token)}`;
  }

  /** Flat payload shape (top-level clickToken/clickUrl) for web-push. */
  buildDeliveryPayload(delivery: {
    title: string;
    body: string;
    url: string | null;
    tag: string | null;
    clickToken: string;
  }): PushPayloadWithTracking {
    const payload: PushPayloadWithTracking = {
      title: delivery.title,
      body: delivery.body,
      clickToken: delivery.clickToken,
      clickUrl: this.buildClickUrl(delivery.clickToken),
    };
    if (delivery.url != null) payload.url = delivery.url;
    if (delivery.tag != null) payload.tag = delivery.tag;
    return payload;
  }

  /** Idempotently stamp clickedAt once. Unknown tokens are a quiet no-op. */
  async recordClick(token: string): Promise<void> {
    if (!token) return;
    try {
      await this.prisma.pushDelivery.updateMany({
        where: { clickToken: token, clickedAt: null },
        data: { clickedAt: new Date() },
      });
    } catch (err) {
      this.logger.warn(
        `push click record failed: ${err instanceof Error ? err.message : err}`,
      );
    }
  }

  // ─── Enqueue (policy gate) ─────────────────────────────────────────

  /**
   * Fire a push notification to every active subscription for the given user
   * that opted into `category`, subject to the member's push policy. Returns
   * the count of immediately successful pushes (0 when held, muted, no
   * subscriptions, or VAPID isn't configured).
   *
   * `options.urgent` is REQUIRED so every caller makes the action-required
   * decision explicitly: non-dismissible Notifications and the confirm-receipt
   * reminder are urgent; informational / wishlist / saved-search / forcePush
   * pushes are not.
   */
  async sendToUser(
    userId: string,
    category: NotificationCategory,
    payload: PushPayload,
    options: PushSendOptions,
  ): Promise<number> {
    if (!this.vapidConfigured) return 0;
    const now = new Date();
    const kind: 'NOTIFICATION' | 'DIRECT' = options.kind ?? 'DIRECT';
    const prefs = await this.getPreferences(userId);

    if (prefs.mutedCategories.includes(category)) {
      await this.recordSkippedDelivery({
        userId,
        category,
        kind,
        title: payload.title,
        body: payload.body,
        url: payload.url,
        tag: payload.tag,
        urgent: options.urgent,
        notificationId: options.notificationId,
        reason: 'muted_category',
      });
      return 0;
    }

    const subs = await this.prisma.pushSubscription.findMany({
      where: {
        userId,
        // Postgres array contains: only fire to devices opted in for this category.
        category: { has: category },
      },
    });
    if (subs.length === 0) return 0;

    const sentLast24h = await this.countRecentNonUrgentSends(userId, now);
    const decision = this.decidePush({
      preferences: prefs,
      category,
      urgent: options.urgent,
      sentNonUrgentLast24h: sentLast24h,
      at: now,
    });
    if (decision.action === 'skip') return 0;

    const held = decision.action === 'hold';
    const dueAt = held ? decision.dueAt : now;
    const deliveries = await Promise.all(
      subs.map((sub) =>
        this.prisma.pushDelivery.create({
          data: {
            userId,
            subscriptionId: sub.id,
            notificationId: options.notificationId ?? null,
            kind,
            category,
            title: payload.title,
            body: payload.body,
            url: payload.url ?? null,
            tag: payload.tag ?? null,
            urgent: options.urgent,
            state: held ? 'HELD' : 'PROCESSING',
            dueAt,
            clickToken: this.createClickToken(),
          },
        }),
      ),
    );
    if (held) return 0;

    const subById = new Map(subs.map((sub) => [sub.id, sub]));
    let sent = 0;
    const CHUNK = 100;
    for (let i = 0; i < deliveries.length; i += CHUNK) {
      const batch = deliveries.slice(i, i + CHUNK);
      const outcomes = await Promise.all(
        batch.map(async (delivery) => {
          const sub = delivery.subscriptionId
            ? subById.get(delivery.subscriptionId)
            : undefined;
          if (!sub) {
            await this.markDeliveryWithoutAttempt(
              delivery.id,
              'PRUNED',
              'subscription_missing',
            );
            return 'PRUNED' as const;
          }
          try {
            const outcome = await this.attemptDelivery(
              delivery,
              sub,
              this.buildDeliveryPayload(delivery),
              now,
            );
            return outcome.state;
          } catch (err) {
            this.logger.warn(
              `immediate push delivery ${delivery.id} failed: ${
                err instanceof Error ? err.message : err
              }`,
            );
            return 'FAILED' as const;
          }
        }),
      );
      sent += outcomes.filter((state) => state === 'SENT').length;
    }
    return sent;
  }

  private async recordSkippedDelivery(input: {
    userId: string;
    category: NotificationCategory;
    kind: 'NOTIFICATION' | 'DIRECT';
    title: string;
    body: string;
    url?: string;
    tag?: string;
    urgent: boolean;
    notificationId?: string;
    reason: string;
  }): Promise<void> {
    try {
      await this.prisma.pushDelivery.create({
        data: {
          userId: input.userId,
          subscriptionId: null,
          notificationId: input.notificationId ?? null,
          kind: input.kind,
          category: input.category,
          title: input.title,
          body: input.body,
          url: input.url ?? null,
          tag: input.tag ?? null,
          urgent: input.urgent,
          state: 'SKIPPED',
          dueAt: null,
          lastError: input.reason,
          clickToken: this.createClickToken(),
        },
      });
    } catch (err) {
      // A ledger failure must not change whether the push goes out.
      this.logger.warn(
        `failed to record skipped push delivery: ${
          err instanceof Error ? err.message : err
        }`,
      );
    }
  }

  private async markDeliveryWithoutAttempt(
    id: string,
    state: 'FAILED' | 'PRUNED' | 'SKIPPED',
    lastError: string,
  ): Promise<void> {
    try {
      await this.prisma.pushDelivery.update({
        where: { id },
        data: { state, lastError },
      });
    } catch (err) {
      this.logger.warn(
        `failed to mark push delivery ${id} ${state}: ${
          err instanceof Error ? err.message : err
        }`,
      );
    }
  }

  // ─── Transport ─────────────────────────────────────────────────────

  /**
   * Send ONE delivery row to ONE subscription and record the outcome on that
   * row. Preserves the legacy _deliver mechanics: tag lives in the JSON
   * payload, TTL 24h, IPv4 agent for Apple's push edge, lastUsedAt bump, and
   * 404/410 pruning of the PushSubscription. `attempts` increments per call.
   */
  async attemptDelivery(
    delivery: { id: string },
    sub: {
      id: string;
      userId: string;
      endpoint: string;
      p256dh: string;
      auth: string;
    },
    payload: PushPayloadWithTracking,
    now: Date = new Date(),
  ): Promise<PushDeliveryAttemptOutcome> {
    if (!this.vapidConfigured) {
      const lastError = 'push_not_configured';
      await this.prisma.pushDelivery.update({
        where: { id: delivery.id },
        data: {
          state: 'FAILED',
          attempts: { increment: 1 },
          lastError,
        },
      });
      return { state: 'FAILED', lastError };
    }

    let outcome: PushDeliveryAttemptOutcome;
    try {
      await webpush.sendNotification(
        {
          endpoint: sub.endpoint,
          keys: { p256dh: sub.p256dh, auth: sub.auth },
        },
        JSON.stringify(payload),
        {
          TTL: 60 * 60 * 24, // 24h — drop if undelivered
          ...(sub.endpoint.startsWith('https://web.push.apple.com/')
            ? { agent: this.appleAgent }
            : {}),
        },
      );
      outcome = { state: 'SENT' };
      // Bump lastUsedAt asynchronously — don't block on this.
      void this.prisma.pushSubscription
        .update({
          where: { id: sub.id },
          data: { lastUsedAt: now },
        })
        .catch(() => undefined);
    } catch (err) {
      const e = err as {
        statusCode?: number;
        code?: string;
        body?: string;
        message?: string;
      };
      const status = e?.statusCode;
      if (status === 410 || status === 404) {
        // Endpoint is gone — the browser unsubscribed / PWA was
        // uninstalled. Drop the row so we don't keep trying.
        await this.prisma.pushSubscription
          .delete({ where: { id: sub.id } })
          .catch(() => undefined);
        this.logger.debug(
          `Pruned dead push subscription (${status}) for user ${sub.userId}`,
        );
        outcome = { state: 'PRUNED', lastError: `HTTP ${status}` };
      } else {
        // Log statusCode + code + body, not just message — a WebPushError's
        // HTTP detail lives in statusCode/body, and a pre-send network error
        // (e.g. the IPv6 ETIMEDOUT that broke iOS push) carries only .code.
        this.logger.warn(
          `push to ${sub.endpoint.slice(0, 40)}… failed: ` +
            `status=${e.statusCode ?? '—'} code=${e.code ?? '—'} ` +
            `msg=${e.message || '—'} body=${(e.body ?? '').slice(0, 120)}`,
        );
        outcome = {
          state: 'FAILED',
          lastError: this.describePushError(e),
        };
      }
    }

    await this.prisma.pushDelivery.update({
      where: { id: delivery.id },
      data: {
        state: outcome.state,
        attempts: { increment: 1 },
        lastError: outcome.lastError ?? null,
        ...(outcome.state === 'SENT' ? { sentAt: now } : {}),
      },
    });
    return outcome;
  }

  private describePushError(e: {
    statusCode?: number;
    code?: string;
    body?: string;
    message?: string;
  }): string {
    const parts: string[] = [];
    if (e.statusCode != null) parts.push(`HTTP ${e.statusCode}`);
    if (e.code) parts.push(e.code);
    if (e.message) parts.push(e.message);
    if (e.body) parts.push(e.body.slice(0, 200));
    return (parts.join(' ').trim() || 'push_failed').slice(0, 500);
  }

  /**
   * Fan a push out to EVERY device opted-in for the given category, across all
   * users. Routed through the same per-member policy gate as every other send
   * (non-urgent, so quiet hours + daily cap apply). Chunked by sendToUser's
   * own 100-delivery batches. Returns the immediate successful-send count.
   */
  async broadcast(
    category: NotificationCategory,
    payload: PushPayload,
  ): Promise<number> {
    if (!this.vapidConfigured) return 0;
    const rows = await this.prisma.pushSubscription.findMany({
      where: { category: { has: category } },
      select: { userId: true },
      distinct: ['userId'],
    });
    let sent = 0;
    for (const row of rows) {
      sent += await this.sendToUser(row.userId, category, payload, {
        urgent: false,
        kind: 'DIRECT',
      });
    }
    return sent;
  }

  /** Weekly cron-callable cleanup. Drops subscriptions that haven't
   * been used in 90 days (the device almost certainly uninstalled
   * the PWA or cleared its SW). Returns the prune count. */
  async pruneStale(maxAgeDays = 90): Promise<number> {
    const cutoff = new Date(Date.now() - maxAgeDays * 24 * 3600 * 1000);
    const result = await this.prisma.pushSubscription.deleteMany({
      where: {
        OR: [
          { lastUsedAt: { lt: cutoff } },
          // Subs that were created but never fired (no lastUsedAt set)
          // get pruned after the same window from their createdAt.
          { lastUsedAt: null, createdAt: { lt: cutoff } },
        ],
      },
    });
    if (result.count > 0) {
      this.logger.log(`Pruned ${result.count} stale push subscriptions`);
    }
    return result.count;
  }
}

export interface PushPreferencesView {
  timezone: string;
  quietHoursEnabled: boolean;
  quietStartMinute: number;
  quietEndMinute: number;
  dailyCap: number;
  mutedCategories: NotificationCategory[];
}

export type PushPreferencesPatch = Partial<PushPreferencesView>;

export interface PushPayload {
  title: string;
  body: string;
  url?: string;
  tag?: string;
}

export interface PushPayloadWithTracking extends PushPayload {
  clickToken: string;
  clickUrl: string;
}

export interface PushSendOptions {
  /** Action-required bypasses the cap; informational pushes are capped. */
  urgent: boolean;
  /** Notification row this push represents, when linked. */
  notificationId?: string;
  kind?: 'NOTIFICATION' | 'DIRECT';
}

export interface PushDeliveryAttemptOutcome {
  state: 'SENT' | 'FAILED' | 'PRUNED';
  lastError?: string;
}
