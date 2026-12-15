import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { LlmService } from '../common/llm/llm.service';
import { ZohoBooksService } from '../zoho/zoho-books.service';

/**
 * System Health monitor — pings every external service ALL Outdoor
 * depends on + reports cron last-run timestamps + a few internal queue
 * depths. Used by /admin/health to give the operator a one-screen
 * answer to "is everything still up?".
 *
 * Service health probes:
 *   - Each probe does a fetch() with a 5s timeout. We don't care
 *     about the response body or even the status code — anything
 *     that returns within 5s means the host is reachable. Timeout =
 *     host unreachable. 5xx = reachable but unhealthy.
 *   - HEAD where possible to avoid bandwidth + side effects. Some
 *     services (Cloudinary, Resend) don't accept HEAD on their root
 *     so we fall back to GET.
 *   - All probes run in parallel via Promise.all so the page renders
 *     in roughly max(probe-latency) ~= 5s worst case.
 *
 * Cron health:
 *   - Cron jobs write `cron:lastrun:<name>` to the Setting table on
 *     each successful run. We read those + check how long ago each
 *     ran vs its expected cadence. "stale" = hasn't run in 3× its
 *     interval (clear signal something broke the scheduler).
 *
 * Queue depths:
 *   - Just a handful of cheap Prisma counts that map to "work
 *     waiting to be done" — e.g. pending tracking polls, unsent
 *     notifications. Renders alongside crons.
 */

export interface ServiceProbe {
  name: string;
  url: string;
  category: 'payment' | 'shipping' | 'kyc' | 'media' | 'search' | 'auth' | 'comms';
  // up         — host reachable, HTTP < 500
  // degraded   — host reachable but 5xx (probably overloaded)
  // down       — fetch errored or timed out (host unreachable)
  // not-configured — operator hasn't supplied the env var/key this
  //                  service needs to run; runtime gracefully disables
  //                  it, so it's not really "down" — it's "off"
  status: 'up' | 'degraded' | 'down' | 'not-configured' | 'unknown';
  latencyMs: number | null;
  httpStatus: number | null;
  detail: string | null;
}

export interface CronStatus {
  name: string;
  schedule: string;
  lastRunAt: Date | null;
  expectedIntervalSec: number;
  // "ok" = ran within expected interval, "stale" = overdue, "never"
  // = no run recorded yet.
  status: 'ok' | 'stale' | 'never';
}

export interface QueueDepth {
  label: string;
  count: number;
  thresholdWarn: number;
  thresholdAlarm: number;
  /** Admin page + filter that reproduces EXACTLY this count, so the card is
   *  clickable straight into the work it is counting. Omitted where no admin
   *  surface lists that queue yet (a wrong link is worse than none). */
  href?: string;
}

const PROBE_TIMEOUT_MS = 5000;

@Injectable()
export class AdminHealthService {
  private readonly logger = new Logger(AdminHealthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly llm: LlmService,
    // ⚠️ THE PROBE THAT ACTUALLY KNOWS. A HEAD to www.zohoapis.com answers for
    // any reachable host — including with an expired refresh token, a revoked
    // app or the wrong org id, which is exactly what breaks invoicing. The
    // deeper check (auth + org visible to these credentials) lives in the Zoho
    // service and used to be called by nobody.
    private readonly zoho: ZohoBooksService,
  ) {}

  // -------------------------------------------------------------------
  // External service probes — parallel HEAD/GET with 5s timeout.
  // -------------------------------------------------------------------
  async probeServices(): Promise<ServiceProbe[]> {
    // Resolve URLs from env (with the same fallbacks the actual
    // services use). We deliberately probe the BASE host, not an
    // authenticated endpoint — a 401/403 still proves the host is
    // up, which is the question we're answering.
    //
    // `requiresEnv` marks services that are inert at runtime unless
    // the operator supplies the listed env var. When missing, we
    // short-circuit the probe and report `not-configured` instead of
    // hitting a default URL and reporting it as "down".
    const targets: Array<
      Omit<ServiceProbe, 'status' | 'latencyMs' | 'httpStatus' | 'detail'> & {
        method: 'HEAD' | 'GET';
        requiresEnv?: string[];
        // Optional request headers (e.g. an API key for an AUTHENTICATED
        // probe). With `authAware`, a 4xx response counts as DEGRADED —
        // for auth'd endpoints a 401/403 means the credential is dead,
        // which is exactly what the probe must catch.
        headers?: Record<string, string>;
        authAware?: boolean;
      }
    > = [
      {
        name: 'Ozow Payments',
        url:
          process.env.OZOW_ENV === 'live'
            ? 'https://one.ozow.com'
            : 'https://stagingone.ozow.com',
        category: 'payment',
        method: 'HEAD',
      },
      {
        name: 'Peach Payments',
        url:
          process.env.PEACH_ENV === 'live'
            ? 'https://secure.peachpayments.com'
            : 'https://testsecure.peachpayments.com',
        category: 'payment',
        method: 'HEAD',
        requiresEnv: ['PEACH_CLIENT_ID', 'PEACH_ENTITY_ID'],
      },
      {
        name: 'Bob Go (courier)',
        url: process.env.BOBGO_BASE_URL ?? 'https://api.sandbox.bobgo.co.za/v2',
        category: 'shipping',
        method: 'HEAD',
        requiresEnv: ['BOBGO_API_KEY'],
      },
      {
        name: 'Cloudinary (images)',
        url: 'https://api.cloudinary.com/v1_1',
        category: 'media',
        method: 'GET',
        requiresEnv: ['CLOUDINARY_CLOUD_NAME'],
      },
      {
        name: 'Meilisearch',
        // Meili has a real /health endpoint that returns {"status":"available"}.
        // If MEILISEARCH_HOST isn't set the runtime disables search
        // entirely (search.service.ts logs a warn), so we mark it
        // not-configured rather than hitting localhost and timing out.
        url: `${process.env.MEILISEARCH_HOST ?? 'http://localhost:7700'}/health`,
        category: 'search',
        method: 'GET',
        requiresEnv: ['MEILISEARCH_HOST'],
      },
      {
        name: 'Didit (identity)',
        url: 'https://verification.didit.me',
        category: 'auth',
        method: 'HEAD',
        requiresEnv: ['DIDIT_API_KEY'],
      },
      {
        name: 'Resend (email)',
        url: 'https://api.resend.com',
        category: 'comms',
        method: 'HEAD',
        requiresEnv: ['RESEND_API_KEY'],
      },
      {
        name: 'SMSPortal',
        url: process.env.SMSPORTAL_BASE_URL ?? 'https://rest.smsportal.com/v1',
        category: 'comms',
        method: 'HEAD',
        requiresEnv: ['SMSPORTAL_CLIENT_ID'],
      },
      // ⚠️ THE AI PROBE IS NOT IN THIS LIST ANY MORE. It used to be an
      // authenticated GET on api.anthropic.com/v1/models. That probed a
      // provider we no longer use (operator, 2026-09-07: Gemini) and, more
      // to the point, a URL probe can only ever answer "is the host up and
      // does the key parse" — not "can this platform get an answer out of
      // the model it is configured for". A wrong LLM_MODEL, an exhausted
      // quota or a project without the API enabled all pass a /models GET
      // and fail every real call. So it is now LlmService.ping(), a genuine
      // one-token completion, appended after this list.
      // ⚠️ THE ZOHO BOOKS ROW IS NOT A URL PROBE ANY MORE. `www.zohoapis.com`
      // answers for anyone with a network, so the row was green with an expired
      // refresh token, a revoked app or the wrong org — the three things that
      // actually stop invoicing. It is now `ZohoBooksService.healthCheck()`,
      // appended below with the AI probe.
    ];

    const [probes, ai, zoho] = await Promise.all([
      this.probeUrlTargets(targets),
      this.probeAi(),
      this.probeZoho(),
    ]);
    return [...probes, ai, zoho];
  }

  /**
   * Books: can these credentials actually see our organisation?
   *
   * A read, so it never throws. `not-configured` when the rail is off (which is
   * not a fault), `degraded` when enabled but the auth/org check fails.
   */
  private async probeZoho(): Promise<ServiceProbe> {
    const h = await this.zoho.healthCheck().catch((err: Error) => ({
      ok: false,
      enabled: true,
      detail: err.message,
    }));
    return {
      name: 'Zoho Books (auth + org)',
      url: 'books/v3/organizations',
      category: 'comms',
      status: !h.enabled ? 'not-configured' : h.ok ? 'up' : 'degraded',
      latencyMs: null,
      httpStatus: null,
      detail: h.detail ?? null,
    };
  }

  /**
   * The AI probe: a real one-token completion through LlmService, not a
   * URL fetch. Never throws — ping() already swallows everything, and a
   * health page that 500s is worse than useless.
   */
  private async probeAi(): Promise<ServiceProbe> {
    const result = await this.llm.ping();
    const configured = this.llm.isConfigured();
    return {
      name: `AI model (${result.provider})`,
      // A label, not a fetched URL — nothing here does an HTTP probe on it.
      url: result.model || '(no model configured)',
      category: 'comms',
      status: !configured ? 'not-configured' : result.ok ? 'up' : 'degraded',
      latencyMs: result.ok ? result.latencyMs : null,
      httpStatus: null,
      detail: !configured
        ? `Missing env: ${result.provider === 'anthropic' ? 'ANTHROPIC_API_KEY / LLM_MODEL' : 'GEMINI_API_KEY'}`
        : result.ok
          ? null
          : (result.error ?? 'ping failed'),
    };
  }

  private probeUrlTargets(
    targets: Array<{
      name: string;
      url: string;
      category: ServiceProbe['category'];
      method: 'HEAD' | 'GET';
      requiresEnv?: string[];
      headers?: Record<string, string>;
      authAware?: boolean;
    }>,
  ): Promise<ServiceProbe[]> {
    return Promise.all(
      targets.map(async (t): Promise<ServiceProbe> => {
        // Short-circuit when the env this service needs isn't set —
        // it's not "down", the operator just hasn't configured it yet.
        if (t.requiresEnv) {
          const missing = t.requiresEnv.filter((k) => !process.env[k]);
          if (missing.length > 0) {
            return {
              name: t.name,
              url: t.url,
              category: t.category,
              status: 'not-configured',
              latencyMs: null,
              httpStatus: null,
              detail: `Missing env: ${missing.join(', ')}`,
            };
          }
        }

        const start = Date.now();
        try {
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
          const res = await fetch(t.url, {
            method: t.method,
            headers: t.headers,
            signal: controller.signal,
          });
          clearTimeout(timeout);
          const latencyMs = Date.now() - start;
          // Default: any response (even 4xx) = host is reachable; 5xx =
          // something server-side is broken. authAware probes are
          // stricter: a 4xx on an authenticated endpoint means the
          // CREDENTIAL is dead → degraded.
          const status: ServiceProbe['status'] = t.authAware
            ? res.ok
              ? 'up'
              : 'degraded'
            : res.status >= 500
              ? 'degraded'
              : 'up';
          return {
            name: t.name,
            url: t.url,
            category: t.category,
            status,
            latencyMs,
            httpStatus: res.status,
            detail:
              status === 'degraded'
                ? t.authAware && res.status === 401
                  ? `HTTP 401 — API key rejected`
                  : `HTTP ${res.status}`
                : null,
          };
        } catch (err) {
          const latencyMs = Date.now() - start;
          const message = (err as Error).message ?? 'unknown error';
          // Localhost probes that fail almost always mean the dev
          // daemon isn't running (Meilisearch, local carrier proxy etc.)
          // — surface a specific hint so the operator knows to start
          // it rather than chase an external-network issue.
          let detail: string;
          if (message.includes('aborted')) {
            detail = `Timeout after ${PROBE_TIMEOUT_MS}ms`;
          } else if (t.url.includes('localhost') || t.url.includes('127.0.0.1')) {
            detail = `${message} (is the local daemon running? Check ${t.url})`;
          } else {
            detail = message;
          }
          return {
            name: t.name,
            url: t.url,
            category: t.category,
            status: 'down',
            latencyMs,
            httpStatus: null,
            detail,
          };
        }
      }),
    );
  }

  // -------------------------------------------------------------------
  // Cron health — read each cron's last-run timestamp from the Setting
  // table and compare to its expected cadence. Crons themselves should
  // upsert `cron:lastrun:<name>` on completion (see tasks.service.ts).
  // -------------------------------------------------------------------
  async cronStatuses(): Promise<CronStatus[]> {
    const definitions: Array<{
      key: string;
      label: string;
      schedule: string;
      expectedIntervalSec: number;
    }> = [
      // ⚠️ `shipping-poll` WAS REMOVED FROM THIS LIST ON 2026-11-06, and this
      // note is the record of why. It watched a Pudo tracking poll that was
      // retired on 2026-09-24 when the courier rail moved to Bob Go — the cron
      // and the `pollPudoShipments()` client went with it (see the note in
      // tasks.service.ts), but this row stayed. A watched job that no longer
      // exists cannot go stale, it can only ever BE stale: the watchdog raised
      // one urgent CRON_STALE on 2026-11-02 and, correctly, never cleared it,
      // because the condition never changed. It sat in the alert queue for four
      // days pointing at a heartbeat from 2026-09-29.
      //
      // The Setting row `cron:lastrun:shipping-poll` is still in the database
      // and is inert, exactly like the deal-* rows above it. Bob Go's tracking
      // arrives by webhook (bobgo-webhook.service.ts) and pending bookings are
      // resolved by the every-5-minutes sweep. There is still no tracking POLL —
      // the backstop for a dropped tracking webhook is the every-30-minutes
      // `bobgo-tracking-reconcile` sweep (one account listing per run, never one
      // request per order), registered further down this list.
      //
      // Every schedule below is cross-checked against the actual @Cron
      // decorators in tasks.service.ts (audit 2026-07-18 — dispatch-sla
      // was declared "every 10 min" while the cron runs hourly, which
      // false-red'd the row for 30 of every 60 minutes).
      //
      // Nightly at 02:40. Deletes the encrypted identity documents behind
      // motivations past their retention date. A retention job that stops
      // running is a POPIA problem, not a missing nicety, so it is watched.
      { key: 'motivation-retention', label: 'Motivation document retention purge', schedule: 'daily 02:40', expectedIntervalSec: 26 * 60 * 60 },
      // Nightly at 03:20. Fires the licence expiry reminders. Reminders that
      // quietly stop are indistinguishable from a quiet month, which is
      // exactly why this is watched.
      { key: 'licence-centre-reminders', label: 'Licence Centre expiry reminders', schedule: 'daily 03:20', expectedIntervalSec: 26 * 60 * 60 },
      // Nightly at 03:35. Sweeps up vault files that lost their row. A
      // retention job that stops running is a POPIA problem, not a bug.
      { key: 'licence-centre-retention', label: 'Licence Centre file retention', schedule: 'daily 03:35', expectedIntervalSec: 26 * 60 * 60 },
      // NOT an app cron — infra/backup/backup.sh writes this heartbeat from the
      // box's own crontab at 02:10, and ONLY on success. So this row goes red
      // for the case an AdminAlert cannot cover: a backup that never ran at
      // all, because the cron was removed, the box was off, or the script died
      // before it finished. The "ran and failed" case raises BACKUP_FAILED.
      { key: 'box-backup', label: 'Nightly backup (database + encrypted uploads)', schedule: 'daily 02:10', expectedIntervalSec: 26 * 60 * 60 },
      // Watches unresolved urgent alerts and the backup heartbeat, and texts
      // the operator. Monitored itself, because a notifier that has quietly
      // stopped is indistinguishable from a quiet week.
      { key: 'ops-alert-watch', label: 'Ops alert watcher (SMS)', schedule: 'every 30 min', expectedIntervalSec: 2 * 60 * 60 },
      { key: 'auction-end', label: 'Auction end sweep', schedule: 'every 1 min', expectedIntervalSec: 60 },
      { key: 'offer-expire', label: 'Offer expiry sweep', schedule: 'every 10 min', expectedIntervalSec: 600 },
      { key: 'dispatch-sla', label: 'Dispatch SLA enforcer', schedule: 'every 1 hour', expectedIntervalSec: 3600 },
      { key: 'push-prune', label: 'Push subscription cleanup', schedule: 'every 1 week', expectedIntervalSec: 604800 },
      { key: 'saved-search-match', label: 'Saved-search alert matcher', schedule: 'every 10 min', expectedIntervalSec: 600 },
      { key: 'stuck-held-funds', label: 'Stuck-held-funds alert + 48h courier auto-release', schedule: 'every 1 hour', expectedIntervalSec: 3600 },
      { key: 'credit-poll', label: 'Service credit snapshot poll', schedule: 'every 15 min', expectedIntervalSec: 900 },
      { key: 'firearm-licence-expiry', label: 'Firearm licence expiry sweep', schedule: 'daily 06:00', expectedIntervalSec: 86400 },
      { key: 'pa-payout-reconcile', label: 'Payout reconcile sweep', schedule: 'every 5 min', expectedIntervalSec: 300 },
      { key: 'auto-payout-sweep', label: 'Automatic payout sweep', schedule: 'every 30 min', expectedIntervalSec: 2 * 60 * 60 },
      { key: 'orphan-reclaim', label: 'Orphaned reservation reclaim', schedule: 'every 5 min', expectedIntervalSec: 300 },
      { key: 'checkout-hold-expiry', label: '15-minute checkout hold expiry', schedule: 'every 1 min', expectedIntervalSec: 60 },
      { key: 'order-status-rollup', label: 'Order status rollup', schedule: 'every 30 min', expectedIntervalSec: 1800 },
      { key: 'zoho-revenue-doc-retry', label: 'Zoho revenue-doc retry', schedule: 'every 1 hour', expectedIntervalSec: 3600 },
      { key: 'email-outbox-retry', label: 'Email outbox retry', schedule: 'every 10 min', expectedIntervalSec: 600 },
      { key: 'trust-score-refresh', label: 'Trust-score refresh', schedule: 'daily 03:00', expectedIntervalSec: 86_400 },
      { key: 'dealer-verification-ageing', label: 'Dealer verification ageing', schedule: 'every 1 hour', expectedIntervalSec: 3600 },
      { key: 'accept-escalation', label: '48h accept escalation', schedule: 'every 10 min', expectedIntervalSec: 600 },
      { key: 'sms-retry', label: 'SMS retry + outage watch', schedule: 'every 10 min', expectedIntervalSec: 600 },
      { key: 'cron-watchdog', label: 'Cron watchdog', schedule: 'every 10 min', expectedIntervalSec: 600 },
      { key: 'alert-reconcile', label: 'Admin alert reconciler', schedule: 'every 10 min', expectedIntervalSec: 600 },
      { key: 'stale-listing-sweep', label: 'Stale listing expiry', schedule: 'daily 04:00', expectedIntervalSec: 86_400 },
      { key: 'photoless-listing-sweep', label: 'Photo-less listing sweep', schedule: 'every 1 hour', expectedIntervalSec: 3600 },
      { key: 'feed-moderation-sweep', label: 'Community feed moderation sweep', schedule: 'every 5 min', expectedIntervalSec: 600 },

      // 🚨 THESE FOUR RAN FOR WEEKS WITH NOTHING WATCHING THEM. They call
      // recordCronRun, so they stamp `cron:lastrun:*` on every pass and LOOK
      // monitored in the database — but they were never added here, and this
      // list is the only thing that turns a stamp into a stale check. Found by
      // diffing the keys the code writes against the keys this array names:
      // 30 written, 27 registered.
      //
      // ⚠️ bobgo-pending-bookings is the one that matters. Bob Go is the live
      // courier rail and EVERY booking there starts unconfirmed — this is the
      // sweep that resolves them. If it stops, parcels sit in limbo, sellers
      // are never told to ship, and the board says nothing, because a job
      // nobody registered cannot go stale.
      { key: 'bobgo-pending-bookings', label: 'Bob Go pending-booking resolver', schedule: 'every 5 min', expectedIntervalSec: 300 },
      // The tracking backstop. Bob Go tracking arrives by webhook, so a dropped
      // one used to freeze a sale for ever; this sweep reads the account listing
      // ONCE per run and applies any forward move through the same path the
      // webhook uses. It is not a poll of N orders. If it stops, missed tracking
      // scans are no longer recovered — stale-parcel-watch below will eventually
      // alert a HUMAN, but nothing will move the order.
      { key: 'bobgo-tracking-reconcile', label: 'Bob Go tracking reconcile', schedule: 'every 30 min', expectedIntervalSec: 1800 },
      // Watches parcels that stopped moving. It is NOT the tracking backstop —
      // that is bobgo-tracking-reconcile above; this one remains the HUMAN alert:
      // it finds sales dispatched more than ten days ago that never reached a
      // terminal state, the shape of a dropped webhook the reconcile could not
      // recover either. If this job stops, the only signal that a parcel is stuck
      // stops with it.
      { key: 'stale-parcel-watch', label: 'Stale parcel watch', schedule: 'every 6 hours', expectedIntervalSec: 6 * 3600 },
      { key: 'stats-rollup', label: 'Nightly stats rollup', schedule: 'daily 02:00', expectedIntervalSec: 86_400 },
      { key: 'event-prune', label: 'User-event prune', schedule: 'weekly', expectedIntervalSec: 7 * 24 * 3600 },
      { key: 'insights-digest', label: 'Weekly insights digest', schedule: 'weekly Mon 06:00', expectedIntervalSec: 7 * 24 * 3600 },

      // Weekly, Sunday 04:40 — the SAPS application tracker's poll of the
      // public enquiry. Gated on `licence_tracker_sweep_enabled`, which ships
      // OFF, so a red row here while the flag is off does NOT mean a fault:
      // an intentionally-gated cron still stamps the heartbeat (the stamp is
      // deliberately ungated), so what a stale row actually means is the box
      // or the schedule, not the flag. Watch it once the flag is turned on.
      { key: 'licence-tracker-sweep', label: 'SAPS application tracker sweep', schedule: 'weekly Sun 04:40', expectedIntervalSec: 7 * 24 * 3600 },
    ];

    const rows = await this.prisma.setting.findMany({
      where: { key: { in: definitions.map((d) => `cron:lastrun:${d.key}`) } },
    });
    const byKey = new Map(rows.map((r) => [r.key, r.updatedAt]));

    return definitions.map((d) => {
      const ts = byKey.get(`cron:lastrun:${d.key}`) ?? null;
      const now = Date.now();
      let status: CronStatus['status'] = 'never';
      if (ts) {
        const ageMs = now - ts.getTime();
        // 3x the interval = stale (occasional slow run is fine, but
        // 3× overdue means the scheduler is broken or the cron crashed).
        status = ageMs > d.expectedIntervalSec * 3000 ? 'stale' : 'ok';
      }
      return {
        name: d.label,
        schedule: d.schedule,
        lastRunAt: ts,
        expectedIntervalSec: d.expectedIntervalSec,
        status,
      };
    });
  }

  // -------------------------------------------------------------------
  // Queue depths — quick proxies for "work waiting to be done". Each
  // has thresholds that the UI uses to colour-code (green / amber / red).
  // -------------------------------------------------------------------
  async queueDepths(): Promise<QueueDepth[]> {
    const day = 24 * 3600 * 1000;
    const [pendingListings, heldNoDispatch, kycPending, listingsAwaitingAnswer] =
      await Promise.all([
        this.prisma.listing.count({ where: { status: 'PENDING_REVIEW' } }),
        this.prisma.transaction.count({
          where: {
            paymentStatus: 'HELD',
            dispatchedAt: null,
            paidAt: { lt: new Date(Date.now() - day) },
          },
        }),
        this.prisma.user.count({
          where: { kycRequiredAt: { not: null }, kycStatus: { not: 'VERIFIED' } },
        }),
        this.prisma.listingQuestion.count({
          where: { status: 'AWAITING_SELLER_ANSWER' },
        }),
      ]);

    // Each href reproduces its own count exactly (the transactions
    // 'dispatch-overdue' and users 'kyc-outstanding' filters were added to
    // AdminService for precisely this). The questions queue has no admin
    // surface listing AWAITING_SELLER_ANSWER, so that card stays unlinked
    // rather than dumping the operator somewhere that shows different rows.
    return [
      { label: 'Listings pending admin review', count: pendingListings, thresholdWarn: 10, thresholdAlarm: 30, href: '/admin/listings?status=PENDING_REVIEW' },
      { label: 'HELD payments past dispatch SLA (24h+)', count: heldNoDispatch, thresholdWarn: 5, thresholdAlarm: 20, href: '/admin/transactions?status=HELD&filter=dispatch-overdue' },
      { label: 'Users with KYC outstanding', count: kycPending, thresholdWarn: 20, thresholdAlarm: 60, href: '/admin/users?filter=kyc-outstanding' },
      { label: 'Listing questions awaiting seller answer', count: listingsAwaitingAnswer, thresholdWarn: 25, thresholdAlarm: 75 },
    ];
  }
}
