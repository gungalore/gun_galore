import { Injectable, Logger } from '@nestjs/common';
import { Resend } from 'resend';
import { FeeModel, NotificationCategory } from '@prisma/client';
import { SmsService } from '../sms/sms.service';
import { PrismaService } from '../prisma/prisma.service';
import { PushService } from '../push/push.service';
import { Saps534Service, Saps534Data } from '../payments/saps534.service';
import { buyerBreakdown, sellerBreakdown } from '../payments/fee-presentation';
import { BRAND_NAME, EMAIL_FROM, SUPPORT_EMAIL } from '../common/brand';
import {
  listingShareMessage,
  welcomeShareMessage,
  whatsappShareUrl,
} from './onboarding-email';

// Compile-time list of the entity types we can link a Notification
// row to. Used by resolveByEntity() callers so typos don't sit silently
// in the codebase. Keep in sync with the linkedType column the migration
// produces.
export type NotificationLinkedType =
  | 'offer'
  | 'transaction'
  | 'bid'
  | 'listing'
  // Bank-account verification rows — linkedId is the USER id. Resolved
  // when the user re-saves bank details or a later verification passes.
  | 'bank'
  // Complaint status/outcome rows — linkedId is the CO-case number (the
  // reference the user actually sees), not the cuid.
  | 'complaint'
  // Licence Centre documents — linkedId is the Credential id. Resolved when
  // the member confirms a renewed date or mutes reminders on that document.
  | 'credential'
  // Licence motivations — linkedId is the Motivation id. Nothing resolves
  // these (the rows are dismissible); the link is carried for the push TAG,
  // so a later outcome on the same document replaces the earlier one.
  | 'motivation'
  // Community feed — a post or comment the member was notified about.
  | 'post'
  | 'comment'
  // SAPS application tracker — linkedId is the TrackedApplication id. Nothing
  // resolves these (the rows are dismissible); the link is carried for the
  // push TAG, so a later status on the same application replaces the earlier
  // alert rather than stacking a second one on the phone.
  | 'tracked_application'
  // Private listing inquiry ("Contact seller") — linkedId is the
  // ListingInquiry id. Dismissible; the conversation lives in the dashboard.
  | 'listing_inquiry'
  // One-time seller Success Fee change notice — linkedId is the campaign key.
  | 'success_fee_change';

interface PersistOpts {
  userId: string;
  category: NotificationCategory;
  type: string;
  title: string;
  body: string;
  url?: string;
  iconKey?: string;
  linkedType?: NotificationLinkedType;
  linkedId?: string;
  /**
   * True = user can swipe-dismiss the row from the inbox.
   * False = row can ONLY be cleared by acting on the linked entity
   *         (server-side resolveByEntity stamp). Action-required
   *         notifications must set this to false.
   * Defaults to false (safer).
   */
  dismissible?: boolean;
  /** Push even though the row is dismissible — for rare informational
   *  events that still deserve the phone buzz (e.g. prize-draw winner). */
  forcePush?: boolean;
}

// Fails open — emails are fire-and-forget; never block the main flow.

// Single source — see backend/src/common/brand.ts. The 80-odd SMS templates
// below still inline "ALL Outdoor:" rather than importing SMS_PREFIX: they are
// literal message copy, and threading a constant through every one would add
// churn without making the next rename any safer (the rename is a sweep either
// way). The From header is different — it also carries the sending DOMAIN,
// which changes at the domain migration.
const FROM = EMAIL_FROM;

// Card-refund settlement window, quoted to buyers. ONE constant because the
// same promise was being made in three different ways — emails said "5–10
// business days", SMS said "5-10", parts of the site said "3–7 working days",
// and the published /refund-policy page says 3–7 business days. The policy
// page is the one the buyer can hold us to, so everything matches it.
// (frontend/lib/status-labels.ts carries the UI-side twin, REFUND_ETA_COPY.)
const REFUND_ETA = '3–7 business days';
const REFUND_ETA_SMS = '3-7 business days'; // plain hyphen — GSM-7 safe

// ─── Brand tokens (matched to the site theme) ─────────────────────────
const TOKEN = {
  bgPage: '#0f0f0f',
  bgCard: '#1a1a1a',
  bgInset: '#262626',
  border: '#2a2a2a',
  textPrimary: '#f5f5f5',
  textSecondary: '#b8b8b8',
  textTertiary: '#888888',
  red: '#C8102E',
  successText: '#2f9e6b',
  successBg: 'rgba(47,158,107,0.12)',
  pendingText: '#f59e0b',
  pendingBg: 'rgba(245,158,11,0.12)',
  errorText: '#ef4444',
  errorBg: 'rgba(239,68,68,0.12)',
};

// ─── Master email template ────────────────────────────────────────────
//
// EVERY transactional email goes through this one helper. The old
// approach (60+ per-event template files on disk + a Handlebars-ish
// renderer + inline `layout()` fallbacks) drifted out of sync, had
// double-R bugs, stuck `[n]` placeholders, broke when Nest CLI didn't
// copy .html assets, and rendered as a white card on iOS Mail because
// dark-theme HTML email is fragile.
//
// This replaces all of that with one HTML structure in code. Site
// theme tokens (TOKEN above) are pasted inline. Dark-mode lockdown
// uses every known technique stacked: color-scheme meta, !important
// on every colour, prefers-color-scheme:light overridden to dark,
// [data-ogsc] Outlook hooks, and the Gmail-specific u + body marker.
//
// One source of truth. One place to fix.

interface EmailRow {
  label: string;
  value: string;
}

interface EmailCta {
  label: string;
  url: string;
}

interface EmailContent {
  /** Short headline, big sans-serif. No HTML. */
  headline: string;
  /** Body — `<strong>` and inline links are OK; no block elements. */
  body: string;
  /** Optional pill above the headline. */
  status?: { tone: 'success' | 'pending' | 'error'; label: string };
  /** Optional labelled rows shown below the body (Reference, Amount, etc). */
  rows?: EmailRow[];
  /** Single primary action button. Optional — info-only emails skip it. */
  cta?: EmailCta;
  /** Quiet line below the CTA (e.g. "Or reply to this email"). */
  footnote?: string;
  /** Preheader shown in the inbox preview; never rendered visible. */
  preheader?: string;
}

function renderEmail(c: EmailContent, logoUrl: string): string {
  const statusBlock = c.status ? statusPill(c.status.tone, c.status.label) : '';
  const rowsBlock = c.rows && c.rows.length > 0 ? rowsTable(c.rows) : '';
  const ctaBlock = c.cta ? ctaButton(c.cta) : '';
  const footnoteBlock = c.footnote
    ? `<p style="margin:18px 0 0;font-size:12px;color:${TOKEN.textTertiary} !important;line-height:1.5;">${c.footnote}</p>`
    : '';
  const preheader = c.preheader
    ? `<div style="display:none !important;visibility:hidden;opacity:0;color:transparent;height:0;width:0;max-height:0;max-width:0;overflow:hidden;mso-hide:all;">${c.preheader}</div>`
    : '';

  return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1.0">
  <meta http-equiv="X-UA-Compatible" content="IE=edge">
  <meta name="x-apple-disable-message-reformatting">
  <meta name="color-scheme" content="dark only">
  <meta name="supported-color-schemes" content="dark only">
  <!--[if mso]>
  <noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript>
  <![endif]-->
  <title>ALL Outdoor</title>
  <style type="text/css">
    /* Aggressive dark-mode lockdown. Even with all of this, Gmail
       may strip the style block on some configs — inline styles
       carry !important too, which is the actual safety net. */
    :root {
      color-scheme: dark only !important;
      supported-color-schemes: dark only !important;
    }
    body, table, td, div, p, a, span { -webkit-font-smoothing: antialiased; }
    body {
      background-color: ${TOKEN.bgPage} !important;
      color: ${TOKEN.textPrimary} !important;
      margin: 0 !important;
      padding: 0 !important;
    }
    @media (prefers-color-scheme: dark) {
      body { background-color: ${TOKEN.bgPage} !important; color: ${TOKEN.textPrimary} !important; }
      .gg-card { background-color: ${TOKEN.bgCard} !important; }
    }
    /* Force dark even when client picked light — iOS Mail respects
       this when color-scheme=dark is also declared. */
    @media (prefers-color-scheme: light) {
      body { background-color: ${TOKEN.bgPage} !important; color: ${TOKEN.textPrimary} !important; }
      .gg-card { background-color: ${TOKEN.bgCard} !important; }
    }
    /* Outlook.com webmail / Outlook for Mac */
    [data-ogsc] body { background-color: ${TOKEN.bgPage} !important; color: ${TOKEN.textPrimary} !important; }
    [data-ogsc] .gg-card { background-color: ${TOKEN.bgCard} !important; }
    [data-ogsb] body { background-color: ${TOKEN.bgPage} !important; }
    [data-ogsb] .gg-card { background-color: ${TOKEN.bgCard} !important; }
    /* Gmail dark-mode hook */
    u + .gg-body, .gg-body {
      background-color: ${TOKEN.bgPage} !important;
      color: ${TOKEN.textPrimary} !important;
    }
  </style>
</head>
<body class="gg-body" style="margin:0 !important;padding:0 !important;background-color:${TOKEN.bgPage} !important;color:${TOKEN.textPrimary} !important;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',system-ui,'Helvetica Neue',Arial,sans-serif;">
  ${preheader}
  <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color:${TOKEN.bgPage} !important;border-collapse:collapse;">
    <tr><td align="center" style="padding:0;">
      <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="600" style="max-width:600px;width:100%;border-collapse:collapse;">

        <!-- Logo header. Image + MSO-only text fallback. Alt text
             shows when the recipient's client blocks remote images. -->
        <tr>
          <td align="center" bgcolor="#ffffff" style="background-color:#ffffff !important;padding:28px 32px;border-bottom:1px solid ${TOKEN.border};">
            <!--[if mso]>
            <span style="font-family:Arial,sans-serif;font-size:20px;font-weight:700;color:#111111;letter-spacing:0.12em;">ALL OUTDOOR</span>
            <![endif]-->
            <!--[if !mso]><!-->
            <img src="${logoUrl}" alt="ALL Outdoor" width="180" height="43"
                 style="display:block;margin:0 auto;border:0;outline:none;text-decoration:none;height:auto;max-width:180px;width:180px;" />
            <!--<![endif]-->
          </td>
        </tr>

        <tr><td style="height:24px;background-color:${TOKEN.bgPage} !important;font-size:0;line-height:0;">&nbsp;</td></tr>

        <!-- Content card -->
        <tr>
          <td style="padding:0 24px;">
            <table role="presentation" class="gg-card" border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color:${TOKEN.bgCard} !important;border:1px solid ${TOKEN.border};border-radius:8px;border-collapse:separate;">
              <tr><td style="padding:32px;">
                ${statusBlock}
                <h1 style="margin:0 0 16px;font-size:22px;font-weight:500;color:${TOKEN.textPrimary} !important;letter-spacing:-0.01em;line-height:1.3;">${escapeHtml(c.headline)}</h1>
                <div style="font-size:15px;color:${TOKEN.textPrimary} !important;line-height:1.6;">${c.body}</div>
                ${rowsBlock}
                ${ctaBlock}
                ${footnoteBlock}
              </td></tr>
            </table>
          </td>
        </tr>

        <tr><td style="height:24px;background-color:${TOKEN.bgPage} !important;font-size:0;line-height:0;">&nbsp;</td></tr>

        <!-- Footer -->
        <tr>
          <td style="padding:0 24px 40px;background-color:${TOKEN.bgPage} !important;">
            <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="border-collapse:collapse;border-top:1px solid ${TOKEN.border};">
              <tr><td style="height:24px;font-size:0;line-height:0;">&nbsp;</td></tr>
              <tr><td align="center"><p style="margin:0;font-size:12px;color:${TOKEN.textTertiary} !important;line-height:1.5;">ALL Outdoor (Pty) Ltd &middot; South Africa</p></td></tr>
              <tr><td align="center" style="padding-top:6px;"><a href="mailto:${SUPPORT_EMAIL}" style="font-size:12px;color:${TOKEN.red} !important;text-decoration:none;">${SUPPORT_EMAIL}</a></td></tr>
              <tr><td align="center" style="padding-top:10px;"><p style="margin:0;font-size:11px;color:${TOKEN.textTertiary} !important;line-height:1.6;">Transactional email related to your ALL Outdoor account.</p></td></tr>
              <tr><td align="center" style="padding-top:4px;"><p style="margin:0;font-size:11px;color:${TOKEN.textTertiary} !important;line-height:1.6;">&copy; ${new Date().getFullYear()} ALL Outdoor. All rights reserved.</p></td></tr>
            </table>
          </td>
        </tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

function statusPill(
  tone: 'success' | 'pending' | 'error',
  label: string,
): string {
  const [text, bg] =
    tone === 'success'
      ? [TOKEN.successText, TOKEN.successBg]
      : tone === 'pending'
        ? [TOKEN.pendingText, TOKEN.pendingBg]
        : [TOKEN.errorText, TOKEN.errorBg];
  const icon =
    tone === 'success'
      ? '&#10003;'
      : tone === 'pending'
        ? '&#9203;'
        : '&#10005;';
  return `<table role="presentation" border="0" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:0 0 20px 0;">
    <tr><td style="background-color:${bg} !important;border:1px solid ${text};border-radius:20px;padding:5px 14px;">
      <span style="font-size:12px;color:${text} !important;font-weight:500;letter-spacing:0.02em;">${icon}&nbsp; ${escapeHtml(label)}</span>
    </td></tr>
  </table>`;
}

function rowsTable(rows: EmailRow[]): string {
  const trs = rows
    .map(
      (r) => `<tr>
        <td style="padding:8px 0;width:170px;vertical-align:top;">
          <span style="font-size:11px;color:${TOKEN.textTertiary} !important;text-transform:uppercase;letter-spacing:0.06em;">${escapeHtml(r.label)}</span>
        </td>
        <td style="padding:8px 0;vertical-align:top;">
          <span style="font-size:14px;color:${TOKEN.textPrimary} !important;font-weight:500;">${escapeHtml(r.value)}</span>
        </td>
      </tr>`,
    )
    .join('');
  return `<table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="border-collapse:collapse;margin-top:24px;padding-top:16px;border-top:1px solid ${TOKEN.border};">
    ${trs}
  </table>`;
}

function ctaButton(cta: EmailCta): string {
  return `<table role="presentation" border="0" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:28px 0 0 0;">
    <tr><td style="background-color:${TOKEN.red} !important;border-radius:6px;">
      <a href="${cta.url}" target="_blank" style="display:inline-block;color:#ffffff !important;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',system-ui,Arial,sans-serif;font-size:15px;font-weight:500;text-decoration:none;padding:14px 32px;border-radius:6px;min-width:220px;text-align:center;letter-spacing:-0.01em;">${escapeHtml(cta.label)}</a>
    </td></tr>
  </table>`;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Inline-emphasis helper kept simple — call sites pass user-supplied
// strings, and the body field is rendered as raw HTML so we can
// inject `<strong>` highlights for prices and item titles. We do
// NOT escape inside `body` — callers must escape user input before
// wrapping in `<strong>` (use `escapeHtml()` for that).
function b(text: string): string {
  return `<strong style="color:${TOKEN.textPrimary} !important;font-weight:600;">${escapeHtml(text)}</strong>`;
}

function formatRand(cents: number) {
  return `R${(cents / 100).toLocaleString('en-ZA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export interface SaleDetails {
  listingTitle: string;
  listingId: string;
  transactionId: string;
  /** The real allocated order reference, when one exists — see
   *  common/order-reference.ts. Optional/absent callers fall back to
   *  the transactionId tail, exactly as orderRef() does. */
  orderReference?: string | null;
  buyerEmail: string;
  buyerName: string;
  buyerPhone?: string | null;
  sellerEmail: string;
  sellerName: string;
  sellerPhone?: string | null;
  listingPrice: number;
  commissionZar: number;
  processingFee: number;
  buyerTotal: number;
  sellerPayout: number;
  /**
   * ⚠️ The EFFECTIVE flag — whether the BUYER was charged the gateway fee as
   * a separate line. Meaningless under BUYNOW_MARKUP, where the fee is inside
   * listingPrice; read feeModel first. See payments/fee-presentation.ts.
   */
  passFeeToBuyer: boolean;
  /**
   * Which fee model priced this sale. Without it these columns cannot be
   * described truthfully: the buyer's confirmation double-counted the fee on
   * every marked-up BUY NOW, and the seller's "Sale price − Commission =
   * Your payout" line did not subtract to the payout it printed.
   */
  feeModel: FeeModel;
  /** Carrier rate — shown to the buyer as ONE figure (no margin since 2026-10-23). */
  shippingCost: number;
  shippingHandlingCents: number;
  shippingMethod: string | null;
  /**
   * Optional TRANSACTION_ACCEPT token URL (`/a/<token>`). When set, the
   * seller's new-sale SMS + email CTA both deep-link to the one-tap
   * Accept page so the seller can accept the sale within 48h WITHOUT
   * needing to sign in. Generated by TransactionsService.sendSaleNotifications
   * from an ActionToken mint. Falls back to the existing dashboard URL
   * for backwards-compat with any caller that doesn't pass it.
   */
  acceptActionUrl?: string;
  /** Raw one-use token for the courier one-tap accept link (never rendered in body). */
  acceptActionToken?: string;
}

export interface DispatchDetails {
  listingTitle: string;
  transactionId: string;
  buyerEmail: string;
  buyerName: string;
  buyerPhone?: string | null;
  trackingReference: string | null;
  shippingMethod: string | null;
}

export interface ListingDecisionDetails {
  listingTitle: string;
  listingId: string;
  sellerEmail: string;
  sellerName: string;
  reason?: string | null;
}

export interface BugReportDetails {
  /** Bug report (default) or an idea submitted via Make a Suggestion. */
  kind?: 'BUG' | 'SUGGESTION';
  /** Human-readable category label, e.g. "Marketplace". */
  category: string;
  /** The member's free-text description (already length-checked upstream). */
  description: string;
  /** User id of the reporter — never a real name. Null for a signed-out report. */
  reporterId: string | null;
  /**
   * The member's public handle (@name), so support can find them in the logs
   * without holding a cuid. Optional so older callers still compile.
   */
  reporterUsername?: string | null;
  /** Their sign-in email, so support can reply. Never shown to other members. */
  reporterEmail?: string | null;
  /** The application the report is about, when the page names one. */
  motivationRef?: string | null;
  /** The page the member reported from, when we have one. */
  url?: string | null;
  /**
   * The last few motivation events, pre-formatted by
   * MotivationActivityService.formatTimeline. Plain text, rendered in a
   * <pre> block so the operator can read the exact step order.
   */
  activity?: string | null;
  /** Optional uploaded screenshot, attached to the operator email. */
  screenshot?: {
    buffer: Buffer;
    filename: string;
  } | null;
}

export interface MotivationFailureTicketDetails {
  referenceNumber: string;
  motivationId: string;
  /** The applicant's handle and email, for the reply and the log lookup. */
  username: string | null;
  email: string | null;
  /** Internal failure text — never sent to the member. */
  error: string;
  /** Already-formatted activity tail. */
  activity: string;
  paidCents: number;
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);
  private readonly resend: Resend | null;
  private readonly appUrl: string;

  constructor(
    private readonly sms: SmsService,
    private readonly prisma: PrismaService,
    private readonly push: PushService,
    private readonly saps534: Saps534Service,
  ) {
    const key = process.env.RESEND_API_KEY;
    this.resend = key ? new Resend(key) : null;
    this.appUrl = process.env.FRONTEND_URL ?? 'http://localhost:3000';
    if (!key) this.logger.warn('RESEND_API_KEY not set — emails disabled');
  }

  // ─── In-app inbox: persist + resolve ──────────────────────────────
  //
  // Every transactional event method below calls `persist()` in addition
  // to its existing email/SMS dispatch — that's what populates the
  // bell badge + the /notifications inbox.
  //
  // Action handlers across the codebase (OffersService.acceptOffer,
  // TransactionsService.markDispatched, etc.) call `resolveByEntity()`
  // to clear the relevant notifications when the user actually takes
  // action. Opening the inbox does NOT resolve anything — that was
  // the explicit user-spec'd behaviour.
  //
  // Both methods fail open: errors are logged but don't throw, so a
  // DB blip never blocks the email/SMS dispatch the user is waiting on.

  /**
   * Convenience wrapper — most existing transactional methods take an
   * email rather than a userId (their primary purpose was firing
   * email/SMS). This looks up the user by email and persists. No-op
   * (with a debug log) when no user matches — emails sent to addresses
   * that aren't in our User table won't get an inbox row, which is
   * the right behaviour (anonymous recipient = no inbox).
   */
  async persistByEmail(
    email: string,
    opts: Omit<PersistOpts, 'userId'>,
  ): Promise<void> {
    try {
      const u = await this.prisma.user.findUnique({
        where: { email },
        select: { id: true },
      });
      if (!u) {
        this.logger.debug(`persistByEmail: no user for ${email} (${opts.type})`);
        return;
      }
      await this.persist({ ...opts, userId: u.id });
    } catch (err) {
      this.logger.error(
        `persistByEmail(${opts.type}) failed: ${err instanceof Error ? err.message : err}`,
      );
    }
  }

  /**
   * Create the inbox row and (for action-required, or dismissible+forcePush)
   * hand the push to PushService's policy gate with the NEW notification id.
   * Returns the created row's id, or null when the inbox write failed — direct
   * senders (wishlist/saved-search) use it to link their PushDelivery rows so
   * dispatch can skip a push whose inbox row was already resolved.
   */
  async persist(opts: PersistOpts): Promise<string | null> {
    let notificationId: string | null = null;
    try {
      const created = await this.prisma.notification.create({
        data: {
          userId: opts.userId,
          category: opts.category,
          type: opts.type,
          title: opts.title,
          body: opts.body,
          url: opts.url ?? null,
          iconKey: opts.iconKey ?? null,
          linkedType: opts.linkedType ?? null,
          linkedId: opts.linkedId ?? null,
          dismissible: opts.dismissible ?? false,
        },
      });
      notificationId = created?.id ?? null;
    } catch (err) {
      // Don't let an in-app inbox failure break the email/SMS flow.
      this.logger.error(
        `persist(${opts.type}) for user ${opts.userId} failed: ${err instanceof Error ? err.message : err}`,
      );
    }

    // Push notification fanout — fire ONLY for action-required events
    // (the inbox rows where dismissible === false). Dismissible rows
    // (counter accepted, refund issued) are informational; pushing those
    // would feel spammy. Email and the in-app inbox still cover them.
    //
    // Fire-and-forget: a push failure (VAPID not configured, dead
    // subscription, etc.) must NOT block whatever upstream caller is
    // waiting on persist(). Every push goes through PushService.sendToUser's
    // single policy gate. Action-required (!dismissible) rows are urgent and
    // bypass the daily cap; dismissible forcePush rows are informational and
    // are subject to the quiet-hours / cap policy.
    if (notificationId && (!opts.dismissible || opts.forcePush)) {
      void this.push
        .sendToUser(
          opts.userId,
          opts.category,
          {
            title: opts.title,
            body: opts.body,
            url: opts.url,
            // Tag: use the linked entity so a second push for the same
            // entity replaces the first instead of stacking. Falls back
            // to type for events without a linked entity (e.g. broadcasts).
            tag: opts.linkedType && opts.linkedId
              ? `${opts.linkedType}:${opts.linkedId}`
              : opts.type,
          },
          {
            urgent: !opts.dismissible,
            notificationId,
            kind: 'NOTIFICATION',
          },
        )
        .catch((err) => {
          this.logger.debug(
            `push for ${opts.type}/${opts.userId} failed silently: ${err instanceof Error ? err.message : err}`,
          );
        });
    }
    return notificationId;
  }

  /**
   * True when push can actually reach this member for buyer events: VAPID is
   * configured and at least one device is subscribed to the BUYER category.
   * The confirm-receipt ladder uses this to decide whether the 12h reminder
   * must fall back to SMS.
   */
  async pushEnabledFor(userId: string): Promise<boolean> {
    if (!this.push.isReady()) return false;
    return this.push.hasActiveSubscription(userId, 'BUYER');
  }

  /**
   * Stamp `resolvedAt` on every unresolved notification linked to the
   * given entity. Called from action handlers (offer accept/reject,
   * transaction dispatch, bid placed) when the user takes the action
   * that an action-required notification was waiting for.
   *
   * Pass `userId` to scope to one user's rows (e.g. only the previous
   * top-bidder's outbid notification on this auction). Omit it to
   * resolve across all recipients (e.g. an auction closes — every
   * losing bidder's outbid notification on that auction is now stale).
   */
  async resolveByEntity(
    linkedType: NotificationLinkedType,
    linkedId: string,
    opts: {
      userId?: string;
      resolvedBy?: 'user_action' | 'auto_expired';
      // Restrict the resolve to specific notification `type` values.
      // REQUIRED for the auction-end sweep: an unscoped resolve in the
      // WON case would race with and wrongly clear the winner's freshly
      // persisted `auction_won` row (same linkedType/linkedId).
      types?: string[];
      // Skip a user (e.g. the winner) when resolving loser rows.
      excludeUserId?: string;
    } = {},
  ): Promise<number> {
    try {
      const r = await this.prisma.notification.updateMany({
        where: {
          linkedType,
          linkedId,
          resolvedAt: null,
          ...(opts.userId ? { userId: opts.userId } : {}),
          ...(opts.excludeUserId
            ? { userId: { not: opts.excludeUserId } }
            : {}),
          ...(opts.types ? { type: { in: opts.types } } : {}),
        },
        data: {
          resolvedAt: new Date(),
          resolvedBy: opts.resolvedBy ?? 'user_action',
        },
      });
      return r.count;
    } catch (err) {
      this.logger.error(
        `resolveByEntity(${linkedType}:${linkedId}) failed: ${err instanceof Error ? err.message : err}`,
      );
      return 0;
    }
  }

  /**
   * Clear the member's action-required "we need your bank details" rows once
   * they actually save them.
   *
   * ⚠️ WHY THIS EXISTS SEPARATELY FROM resolveByEntity('bank', …). The refund
   * rows below are linked to the TRANSACTION (`linkedType: 'transaction'`) so
   * the order/amount context travels with the row, but the member's fix is
   * saving bank details — which resolved only `('bank', userId)`. The two
   * never met, so a row that asked the member to act could not be cleared by
   * the act: it sat non-dismissibly in the inbox (and counted toward the bell
   * badge) until an admin happened to touch the transaction. This is the
   * member-side resolver for exactly those rows.
   *
   * Only dismissible:false rows are touched, so the informational
   * `refund_issued`/`sale_rejected` variants (which the member can × away) are
   * left alone. Fails open like every resolve path.
   */
  async resolveBankDetailTasks(userId: string): Promise<number> {
    try {
      const r = await this.prisma.notification.updateMany({
        where: {
          userId,
          resolvedAt: null,
          dismissible: false,
          type: {
            in: ['refund_needs_bank_details', 'refund_issued', 'sale_rejected'],
          },
        },
        data: { resolvedAt: new Date(), resolvedBy: 'user_action' },
      });
      return r.count;
    } catch (err) {
      this.logger.error(
        `resolveBankDetailTasks(${userId}) failed: ${err instanceof Error ? err.message : err}`,
      );
      return 0;
    }
  }

  // ─── Community feed ──────────────────────────────────────────────
  // In-app + push only for the MVP. Feed activity is informational and must
  // not become a second email/SMS inbox — always dismissible, never a send on
  // a channel the member did not expect. Usernames only, never real names.
  async postLiked(d: {
    recipientId: string;
    actorUsername: string;
    postId: string;
    postTitle?: string;
  }): Promise<void> {
    await this.persist({
      userId: d.recipientId,
      category: 'ACCOUNT',
      type: 'post_liked',
      title: 'Someone liked your post',
      body: `@${d.actorUsername} liked your post${
        d.postTitle ? ` "${d.postTitle}"` : ''
      }.`,
      url: `/community/p/${d.postId}`,
      linkedType: 'post',
      linkedId: d.postId,
      dismissible: true,
    });
  }

  async commentReply(d: {
    recipientId: string;
    actorUsername: string;
    postId: string;
    commentId: string;
  }): Promise<void> {
    await this.persist({
      userId: d.recipientId,
      category: 'ACCOUNT',
      type: 'comment_reply',
      title: 'New reply',
      body: `@${d.actorUsername} replied to you in the community.`,
      url: `/community/p/${d.postId}`,
      linkedType: 'comment',
      linkedId: d.commentId,
      dismissible: true,
    });
  }

  async newFollower(d: {
    recipientId: string;
    actorUsername: string;
  }): Promise<void> {
    await this.persist({
      userId: d.recipientId,
      category: 'ACCOUNT',
      type: 'new_follower',
      title: 'New follower',
      body: `@${d.actorUsername} started following you.`,
      url: `/community/u/${d.actorUsername}`,
      dismissible: true,
    });
  }

  /**
   * A post was put aside for a human moderator. This is the ONLY "your post"
   * notification that fires before publication — a successfully published post
   * is silent by operator decision (2026-11-23).
   */
  async postHeldForReview(d: {
    recipientId: string;
    postId: string;
  }): Promise<void> {
    await this.persist({
      userId: d.recipientId,
      category: 'ACCOUNT',
      type: 'post_held',
      title: 'Your post is being reviewed',
      body: 'A moderator needs to take a look before it appears in the feed.',
      url: `/community/p/${d.postId}`,
      linkedType: 'post',
      linkedId: d.postId,
      dismissible: true,
    });
  }

  async postRejected(d: {
    recipientId: string;
    postId: string;
    reason?: string;
  }): Promise<void> {
    await this.persist({
      userId: d.recipientId,
      category: 'ACCOUNT',
      type: 'post_rejected',
      title: 'Your post was removed',
      body: 'Something in it broke our content rules. Open it to dispute the decision.',
      url: `/community/p/${d.postId}`,
      linkedType: 'post',
      linkedId: d.postId,
      dismissible: true,
    });
  }

  // Wrap the pure renderEmail() helper with the logo URL injection so
  // every method call site is a clean `this.email({...})` rather than
  // having to remember to pass logoUrl. Defaults to the PUBLIC prod
  // URL because dev recipients (iOS Mail on a phone, Gmail in a
  // browser) can't reach localhost:3000. Override via EMAIL_LOGO_URL
  // when you want to point at a Cloudinary copy.
  private email(content: EmailContent): string {
    // ?v= is a CACHE BUSTER, not decoration. Cloudflare fronts /public with a
    // 30-day max-age, so replacing the email logo in place left the edge — and
    // every mail client that had already cached it — serving the old artwork.
    // Bump this whenever the file is replaced. Mirrors frontend/lib/asset-version.ts.
    const logoUrl =
      process.env.EMAIL_LOGO_URL ??
      // ⚠️ alloutdoor.co.za, NOT gungalore.co.za. This still pointed at the
      // pre-rebrand domain, so every transactional email was fetching its
      // header logo from the retired host — which is a redirect at best and a
      // broken image the day that host stops answering.
      'https://alloutdoor.co.za/brand/email-logo-light.png?v=20261223';
    return renderEmail(content, logoUrl);
  }

  // ---------------------------------------------------------------
  // Buyer: order confirmed (payment HELD)
  // ---------------------------------------------------------------
  async orderConfirmedBuyer(d: SaleDetails) {
    const txUrl = `${this.appUrl}/transactions/${d.transactionId}`;
    // COLLECTION is an in-person pickup with no dispatch step — it completes
    // when the buyer taps "Confirm collection" (which releases the seller's
    // payment), not via courier delivery. Swap the courier copy out so we
    // don't tell a trailer/caravan buyer to wait for a dispatch SMS that
    // never comes.
    const isCollection = d.shippingMethod === 'COLLECTION';
    // ⚠️ ONE SHARED BUILDER, AND THE ROWS FOOT.
    //
    // This used to print "Listing price", then a "Processing fee" gated on
    // d.passFeeToBuyer, then "Total paid" — with no delivery row at all. On a
    // marked-up BUY NOW the fee is ALREADY inside the listing price, so the
    // email showed the buyer a charge that had not been added, and the rows
    // did not reconcile to the total in either direction.
    const shown = buyerBreakdown(d);
    if (!shown.balances) {
      // Cannot happen for a row the current checkout wrote, and the spec
      // covers the matrix. But an email is the one artefact we cannot recall,
      // so a row that does not foot leaves a trace rather than going out
      // silently. Same guard the receipt carries.
      this.logger.error(
        `orderConfirmedBuyer ${d.transactionId}: rows do not sum to buyerTotal (${shown.total}) — fee model ${d.feeModel}`,
      );
    }
    const rows: { label: string; value: string }[] = [
      { label: 'Reference', value: d.transactionId.slice(-8).toUpperCase() },
      ...shown.lines.map((l) => ({
        label: l.label,
        value: formatRand(l.cents),
      })),
      { label: shown.totalLabel, value: formatRand(shown.total) },
      {
        label: 'Shipping method',
        value: prettyShippingMethod(d.shippingMethod),
      },
    ];
    const html = this.email({
      status: { tone: 'success', label: 'Order confirmed' },
      headline: 'Order confirmed',
      body: isCollection
        ? `Hi ${b(d.buyerName)}, your purchase of ${b(d.listingTitle)} has been confirmed. This is a <b>collection</b> item — the seller's contact details are on your order page. Arrange a pickup, and once you have the item tap <b>Confirm collection</b> (that's what releases the seller's payment).`
        : `Hi ${b(d.buyerName)}, your purchase of ${b(d.listingTitle)} has been confirmed. The seller has been notified and will dispatch your item soon.`,
      rows,
      cta: { label: 'View order', url: txUrl },
      preheader: `Order confirmed — ${d.listingTitle}`,
    });
    await this.send(d.buyerEmail, 'Order confirmed — ' + d.listingTitle, html);
    await this.sendSms(
      d.buyerPhone,
      isCollection
        ? `ALL Outdoor: Order confirmed for ${truncate(d.listingTitle, 40)}. Total paid ${formatRand(d.buyerTotal)}. Collection item — seller contact is on your order page; tap Confirm collection when you have it.`
        : `ALL Outdoor: Order confirmed for ${truncate(d.listingTitle, 40)}. Total paid ${formatRand(d.buyerTotal)}. We'll SMS again when it's dispatched.`,
      `order-confirmed-${d.transactionId}`,
    );
  }

  // ---------------------------------------------------------------
  // Buyer: PRIVATE_ARRANGE payment received, waiting for seller accept.
  // Deliberately contains NO seller contact details. Those are revealed by
  // privateArrangeContactReveal only after the seller accepts.
  // ---------------------------------------------------------------
  async privateArrangePaymentHeldBuyer(d: SaleDetails) {
    const txUrl = `${this.appUrl}/transactions/${d.transactionId}`;
    const html = this.email({
      status: { tone: 'success', label: 'Payment received' },
      headline: 'Payment received',
      body: `Hi ${b(d.buyerName)}, we're holding your ${b(formatRand(d.buyerTotal))} payment for ${b(d.listingTitle)}. The seller has 48 hours to accept; once they do we'll send their contact details so you can arrange the handover.`,
      rows: [
        { label: 'Reference', value: d.transactionId.slice(-8).toUpperCase() },
      ],
      cta: { label: 'View order', url: txUrl },
      preheader: `Payment received - waiting for the seller to accept`,
    });
    await this.send(
      d.buyerEmail,
      'Payment received - ' + d.listingTitle,
      html,
    );
    await this.sendSms(
      d.buyerPhone,
      `ALL Outdoor: Payment received for ${truncate(d.listingTitle, 40)}. Waiting for the seller to accept. We'll send their contact details once they do.`,
      `pa-awaiting-accept-${d.transactionId}`,
    );
    await this.persistByEmail(d.buyerEmail, {
      category: 'BUYER',
      type: 'private_arrange_payment_held',
      title: 'Payment received',
      body: `${d.listingTitle} - waiting for the seller to accept. Their contact details follow once accepted.`,
      url: txUrl,
      iconKey: 'transaction',
      linkedType: 'transaction',
      linkedId: d.transactionId,
      dismissible: true,
    });
  }

  // ---------------------------------------------------------------
  // Buyer: ONE consolidated confirmation for a multi-item cart Order
  // (Phase 8b). The per-line "order confirmed" email/SMS is suppressed for
  // order children, so this fires exactly once for the whole basket.
  // ---------------------------------------------------------------
  async orderConfirmedBuyerMulti(d: {
    buyerEmail: string | null;
    buyerName: string;
    buyerPhone: string | null;
    orderId: string;
    orderReference: string;
    itemCount: number;
    buyerTotal: number;
  }) {
    const orderUrl = `${this.appUrl}/orders/${d.orderId}`;
    const items = `${d.itemCount} item${d.itemCount === 1 ? '' : 's'}`;
    const html = this.email({
      status: { tone: 'success', label: 'Order confirmed' },
      headline: 'Order confirmed',
      body: `Hi ${b(d.buyerName)}, your order of ${b(items)} has been confirmed and the seller has been notified. You can track each item from your order page; we'll SMS you as items are dispatched.`,
      rows: [
        { label: 'Order reference', value: d.orderReference },
        { label: 'Items', value: items },
        { label: 'Total paid', value: formatRand(d.buyerTotal) },
      ],
      cta: { label: 'View order', url: orderUrl },
      preheader: `Order confirmed — ${items}`,
    });
    if (d.buyerEmail) {
      await this.send(d.buyerEmail, 'Order confirmed — ' + items, html);
    }
    await this.sendSms(
      d.buyerPhone,
      `ALL Outdoor: Order confirmed (${items}). Total paid ${formatRand(d.buyerTotal)}. We'll SMS again as items are dispatched.`,
      `order-confirmed-multi-${d.orderId}`,
    );
  }

  // ---------------------------------------------------------------
  // Seller: new sale received (payment HELD)
  // ---------------------------------------------------------------
  // Mid-window "clock is running" reminder to the seller on an unaccepted
  // paid sale (and the deadline-passed notice at escalation, hoursLeft=0).
  // The ORIGINAL new_sale inbox row is still the unresolved action-required
  // one, so this row is dismissible but force-pushed — the phone buzzes
  // without duplicating the actionable entry.
  async saleAcceptReminderSeller(d: {
    sellerEmail: string;
    sellerName: string;
    sellerPhone?: string | null;
    listingTitle: string;
    transactionId: string;
    /** Whole hours until the accept deadline; 0 = deadline has passed. */
    hoursLeft: number;
    /** One-tap accept/reject link (TRANSACTION_ACCEPT token) when minted. */
    actionUrl?: string;
    /** The raw token behind actionUrl, for the one-tap a<token> link. */
    actionToken?: string;
  }) {
    const overdue = d.hoursLeft <= 0;
    const url = d.actionUrl ?? `${this.appUrl}/transactions/${d.transactionId}`;
    await this.persistByEmail(d.sellerEmail, {
      category: 'SELLER',
      type: overdue ? 'sale_accept_overdue' : 'sale_accept_reminder',
      title: overdue
        ? 'Sale response overdue'
        : `~${d.hoursLeft}h left to accept your sale`,
      body: overdue
        ? `You didn't respond to the sale of ${d.listingTitle} in time — our team is reviewing it. Accept or decline NOW to keep the sale.`
        : `The buyer of ${d.listingTitle} has paid and is waiting. Accept or decline before the deadline or the sale escalates to support.`,
      url: d.actionToken
        ? `/a/${d.actionToken}`
        : `/transactions/${d.transactionId}`,
      iconKey: 'sold',
      linkedType: 'transaction',
      linkedId: d.transactionId,
      dismissible: true,
      forcePush: true,
    });
    const html = this.email({
      status: { tone: overdue ? 'error' : 'pending', label: overdue ? 'Overdue' : 'Reminder' },
      headline: overdue
        ? 'Your sale needs a response — now'
        : 'Your sale is waiting for you',
      body: overdue
        ? `Hi ${b(d.sellerName)}, the response window for ${b(d.listingTitle)} has passed and the sale has been flagged to our team. Accept or decline immediately — unresponded sales are refunded to the buyer and count against your seller standing.`
        : `Hi ${b(d.sellerName)}, the buyer of ${b(d.listingTitle)} has PAID and is waiting for you to accept. About ${b(String(d.hoursLeft))} hours remain — if the window lapses, the sale escalates to support and may be refunded.`,
      cta: { label: overdue ? 'Respond now' : 'Accept or decline', url },
      preheader: overdue
        ? `Overdue: respond to the sale of ${d.listingTitle}`
        : `~${d.hoursLeft}h left to accept ${d.listingTitle}`,
    });
    await this.send(
      d.sellerEmail,
      overdue
        ? `Overdue: respond to your sale — ${d.listingTitle}`
        : `Reminder: ~${d.hoursLeft}h left to accept or decline — ${d.listingTitle}`,
      html,
    );
    await this.sendSms(
      d.sellerPhone,
      overdue
        ? `ALL Outdoor: your sale of ${truncate(d.listingTitle, 24)} is OVERDUE for a response. Act now: ${url}`
        : `ALL Outdoor: ~${d.hoursLeft}h left to accept/decline your sale of ${truncate(d.listingTitle, 24)}. One tap: ${url}`,
      `accept-reminder-${d.transactionId}${overdue ? '-overdue' : ''}`,
      {
      },
    );
  }

  // ---------------------------------------------------------------
  // Offer-expiry reminder to the SELLER (~12h before a PENDING offer
  // lapses). Reuses the OFFER_DECISION action token so the SMS stays
  // one-tap. Dismissible + force-pushed: the original offer_received row
  // is the unresolved action; this just buzzes the phone once.
  // ---------------------------------------------------------------
  async offerExpiryReminderSeller(d: {
    sellerEmail: string;
    sellerName: string;
    sellerPhone?: string | null;
    buyerName: string;
    listingTitle: string;
    listingId: string;
    offerId: string;
    offerAmount: number;
    quantity?: number;
    totalAmount?: number;
    hoursLeft: number;
    actionUrl?: string;
  }) {
    const url = d.actionUrl ?? `${this.appUrl}/offers/received`;
    await this.persistByEmail(d.sellerEmail, {
      category: 'SELLER',
      type: 'offer_expiry_reminder',
      title: `~${d.hoursLeft}h left to answer an offer`,
      body: `${d.buyerName}'s ${this.offerPriceLabel(d.offerAmount, d.quantity, d.totalAmount)} offer on ${d.listingTitle} expires soon — accept, counter or decline before it lapses.`,
      url: d.actionUrl ?? '/offers/received',
      iconKey: 'offer',
      linkedType: 'offer',
      linkedId: d.offerId,
      dismissible: true,
      forcePush: true,
    });
    const html = this.email({
      status: { tone: 'pending', label: 'Offer expiring' },
      headline: 'An offer is about to expire',
      body: `Hi ${b(d.sellerName)}, ${b(d.buyerName)}'s offer of ${b(this.offerPriceLabel(d.offerAmount, d.quantity, d.totalAmount))} on ${b(d.listingTitle)} expires in about ${b(String(d.hoursLeft))} hours. Accept, counter, or decline it before then — once it lapses the buyer is told you didn't respond and the sale is lost. A lapse records no strike, but responding keeps the sale.`,
      rows: [
        { label: 'Item', value: d.listingTitle },
        { label: 'Offer amount', value: this.offerPriceLabel(d.offerAmount, d.quantity, d.totalAmount) },
      ],
      cta: { label: 'Review offer', url },
      preheader: `~${d.hoursLeft}h left to answer ${d.buyerName}'s offer`,
    });
    await this.send(
      d.sellerEmail,
      `Reminder: an offer on ${d.listingTitle} is expiring`,
      html,
    );
    if (d.actionUrl) {
      await this.sendSms(
        d.sellerPhone,
        `ALL Outdoor: ~${d.hoursLeft}h left to answer ${this.offerPriceSms(d.offerAmount, d.quantity, d.totalAmount)} offer on ${truncate(d.listingTitle, 22)}. Accept/decline/counter: ${d.actionUrl}`,
        `offer-reminder-${d.offerId}`,
      );
    }
  }

  // ---------------------------------------------------------------
  // A PENDING offer lapsed unanswered — tell the SELLER they missed a
  // real sale (the buyer already gets offerExpiredBuyer). Informational,
  // dismissible; no strike is recorded for a lapse.
  // ---------------------------------------------------------------
  async offerExpiredSeller(d: {
    sellerEmail: string;
    sellerName: string;
    buyerName?: string;
    listingTitle: string;
    listingId: string;
    offerId: string;
    offerAmount: number;
    quantity?: number;
    totalAmount?: number;
  }) {
    await this.persistByEmail(d.sellerEmail, {
      category: 'SELLER',
      type: 'offer_expired_seller',
      title: 'You missed an offer',
      body: `${d.buyerName ?? 'A buyer'}'s ${this.offerPriceLabel(d.offerAmount, d.quantity, d.totalAmount)} offer on ${d.listingTitle} expired before you responded.`,
      url: `/listings/${d.listingId}`,
      iconKey: 'offer',
      linkedType: 'offer',
      linkedId: d.offerId,
      dismissible: true,
    });
    const html = this.email({
      status: { tone: 'pending', label: 'Offer expired' },
      headline: 'An offer expired unanswered',
      body: `Hi ${b(d.sellerName)}, an offer of ${b(this.offerPriceLabel(d.offerAmount, d.quantity, d.totalAmount))} on ${b(d.listingTitle)} expired because it wasn't answered in time. Your listing is still active — responding faster next time keeps buyers from walking. No strike is recorded for a lapse.`,
      rows: [{ label: 'Item', value: d.listingTitle }],
      cta: {
        label: 'View listing',
        url: `${this.appUrl}/listings/${d.listingId}`,
      },
      preheader: `An offer on ${d.listingTitle} expired`,
    });
    await this.send(d.sellerEmail, `An offer on ${d.listingTitle} expired`, html);
  }

  // ---------------------------------------------------------------
  // Pay-window reminder to the BUYER on an ACCEPTED offer (~6h before the
  // 24h pay window lapses + strikes them). Reuses the CHECKOUT token so the
  // SMS deep-links straight to checkout. Dismissible + force-pushed.
  // ---------------------------------------------------------------
  async offerPayReminderBuyer(d: {
    buyerEmail: string;
    buyerName: string;
    buyerPhone?: string | null;
    listingTitle: string;
    listingId: string;
    offerId: string;
    amount: number;
    quantity?: number;
    totalAmount?: number;
    hoursLeft: number;
    actionUrl?: string;
  }) {
    const url = d.actionUrl ?? `${this.appUrl}/listings/${d.listingId}`;
    await this.persistByEmail(d.buyerEmail, {
      category: 'BUYER',
      type: 'offer_pay_reminder',
      title: `~${d.hoursLeft}h left to pay`,
      body: `Your offer on ${d.listingTitle} was accepted — pay within about ${d.hoursLeft}h to keep it.`,
      url: d.actionUrl ?? `/listings/${d.listingId}`,
      iconKey: 'cart',
      linkedType: 'offer',
      linkedId: d.offerId,
      dismissible: true,
      forcePush: true,
    });
    const html = this.email({
      status: { tone: 'pending', label: 'Payment due' },
      headline: 'Pay for your accepted offer',
      body: `Hi ${b(d.buyerName)}, the seller accepted your offer of ${b(this.offerPriceLabel(d.amount, d.quantity, d.totalAmount))} on ${b(d.listingTitle)}. About ${b(String(d.hoursLeft))} hours remain to pay — if the window lapses the sale is cancelled and it counts against your buyer standing.`,
      rows: [
        { label: 'Item', value: d.listingTitle },
        { label: 'Agreed price', value: this.offerPriceLabel(d.amount, d.quantity, d.totalAmount) },
      ],
      cta: { label: 'Pay now', url },
      preheader: `~${d.hoursLeft}h left to pay for ${d.listingTitle}`,
    });
    await this.send(
      d.buyerEmail,
      `Reminder: pay for ${d.listingTitle} before it lapses`,
      html,
    );
    await this.sendSms(
      d.buyerPhone,
      `ALL Outdoor: ~${d.hoursLeft}h left to pay for ${truncate(d.listingTitle, 26)} (your offer was accepted). Pay: ${url}`,
      `offer-pay-reminder-${d.offerId}`,
    );
  }

  // ---------------------------------------------------------------
  // Expiry reminder to the BUYER on a COUNTERED offer (~12h left to accept
  // or reject the seller's counter). Reuses a fresh COUNTER_DECISION token
  // so the SMS stays one-tap. Dismissible + force-pushed. This is the mirror
  // image of offerCountered: same destination, "your window is closing"
  // framing instead of "you have a counter".
  // ---------------------------------------------------------------
  async offerCounterExpiryReminderBuyer(d: {
    buyerEmail: string;
    buyerName: string;
    buyerPhone?: string | null;
    listingTitle: string;
    listingId: string;
    offerId: string;
    counterAmount: number;
    quantity?: number;
    totalAmount?: number;
    hoursLeft: number;
    actionUrl?: string;
  }) {
    const url = d.actionUrl ?? `${this.appUrl}/my/offers`;
    await this.persistByEmail(d.buyerEmail, {
      category: 'BUYER',
      type: 'offer_counter_expiry_reminder',
      title: `~${d.hoursLeft}h left to answer a counter`,
      body: `The seller countered your offer on ${d.listingTitle} at ${this.offerPriceLabel(d.counterAmount, d.quantity, d.totalAmount)} — accept or reject it before it expires.`,
      url: d.actionUrl ?? '/my/offers',
      iconKey: 'offer',
      linkedType: 'offer',
      linkedId: d.offerId,
      dismissible: true,
      forcePush: true,
    });
    const html = this.email({
      status: { tone: 'pending', label: 'Counter expiring' },
      headline: 'A counter-offer is about to expire',
      body: `Hi ${b(d.buyerName)}, the seller countered your offer on ${b(d.listingTitle)} at ${b(this.offerPriceLabel(d.counterAmount, d.quantity, d.totalAmount))}. You have about ${b(String(d.hoursLeft))} hours to accept or reject it — if it lapses the counter is gone and the item stays on sale.`,
      rows: [
        { label: 'Item', value: d.listingTitle },
        { label: 'Seller counter', value: this.offerPriceLabel(d.counterAmount, d.quantity, d.totalAmount) },
      ],
      cta: { label: 'Answer the counter', url },
      preheader: `~${d.hoursLeft}h left to answer the counter on ${d.listingTitle}`,
    });
    await this.send(
      d.buyerEmail,
      `Reminder: answer the counter on ${d.listingTitle}`,
      html,
    );
    if (d.actionUrl) {
      await this.sendSms(
        d.buyerPhone,
        `ALL Outdoor: ~${d.hoursLeft}h left to answer the seller's ${this.offerPriceSms(d.counterAmount, d.quantity, d.totalAmount)} counter on ${truncate(d.listingTitle, 22)}. Accept/decline: ${d.actionUrl}`,
        `counter-reminder-${d.offerId}`,
      );
    }
  }

  // ---------------------------------------------------------------
  // Pay-window reminder to an AUCTION WINNER (~6h before the 24h pay
  // window lapses → EXPIRED + strike). Reuses a fresh CHECKOUT token so
  // the SMS deep-links to checkout. Dismissible + force-pushed.
  // ---------------------------------------------------------------
  async auctionPayReminderWinner(d: {
    buyerEmail: string;
    buyerName: string;
    buyerPhone?: string | null;
    listingTitle: string;
    listingId: string;
    amount: number;
    hoursLeft: number;
    actionUrl?: string;
  }) {
    const url = d.actionUrl ?? `${this.appUrl}/listings/${d.listingId}`;
    await this.persistByEmail(d.buyerEmail, {
      category: 'BUYER',
      type: 'auction_pay_reminder',
      title: `~${d.hoursLeft}h left to pay for your win`,
      body: `You won ${d.listingTitle} — pay within about ${d.hoursLeft}h to keep it.`,
      url: d.actionUrl ?? `/listings/${d.listingId}`,
      iconKey: 'cart',
      linkedType: 'listing',
      linkedId: d.listingId,
      dismissible: true,
      forcePush: true,
    });
    const html = this.email({
      status: { tone: 'pending', label: 'Payment due' },
      headline: 'Pay for your winning bid',
      body: `Hi ${b(d.buyerName)}, you won ${b(d.listingTitle)} with a bid of ${b(formatRand(d.amount))}. About ${b(String(d.hoursLeft))} hours remain to pay — if the window lapses you lose the item and it counts against your bidding standing (three strikes suspends bidding).`,
      rows: [
        { label: 'Item', value: d.listingTitle },
        { label: 'Winning bid', value: formatRand(d.amount) },
      ],
      cta: { label: 'Pay now', url },
      preheader: `~${d.hoursLeft}h left to pay for ${d.listingTitle}`,
    });
    await this.send(
      d.buyerEmail,
      `Reminder: pay for your winning bid — ${d.listingTitle}`,
      html,
    );
    await this.sendSms(
      d.buyerPhone,
      `ALL Outdoor: ~${d.hoursLeft}h left to pay for ${truncate(d.listingTitle, 26)} (you won it). Pay: ${url}`,
      `auction-pay-reminder-${d.listingId}`,
    );
  }

  async newSaleSeller(d: SaleDetails) {
    // ⚠️ ONE SET OF NUMBERS ACROSS EMAIL, INBOX AND SMS. Hoisted to the top of
    // the method because the inbox row is built long before the email body,
    // and it used to quote d.listingPrice — the BUYER's marked-up price — so
    // a seller's phone said "sold for R511.97" while the email beside it said
    // "Your price R450.00". Same sale, two numbers.
    const sellerRows = sellerBreakdown(d);
    if (!sellerRows.balances) {
      this.logger.error(
        `newSaleSeller ${d.transactionId}: gross − deductions ≠ payout (${sellerRows.net}) — fee model ${d.feeModel}`,
      );
    }
    const txUrl = `${this.appUrl}/transactions/${d.transactionId}`;
    // When TransactionsService minted a TRANSACTION_ACCEPT token we
    // prefer the /a/<token> link in BOTH email CTA + SMS — that lets
    // the seller hit Accept with one tap, no the identity provider sign-in required.
    // Fall back to the regular txUrl when absent (backward-compat with
    // any caller that hasn't been updated to mint a token yet, e.g. an
    // older code path or a manual admin-fire).
    const acceptUrl = d.acceptActionUrl ?? txUrl;
    const hasAcceptToken = Boolean(d.acceptActionUrl);
    // In-app inbox: action-required. With the new state machine the
    // seller's FIRST job is to ACCEPT (48h SLA); dispatch (5d SLA) only
    // starts after Accept. The inbox row deep-links to the same accept
    // URL so a tap from /notifications lands on the Accept page.
    // Cleared when TransactionsService.acceptTransaction OR
    // .markDispatched fires resolveByEntity('transaction', txId).
    await this.persistByEmail(d.sellerEmail, {
      category: 'SELLER',
      type: 'new_sale',
      title: 'Your listing sold',
      body: hasAcceptToken
        ? `${d.listingTitle} sold — ${formatRand(sellerRows.net)} to you, accept or decline within 48h`
        : `${d.listingTitle} sold — ${formatRand(sellerRows.net)} to you, dispatch within 48h`,
      // When we have a token URL, point the inbox row at it directly so
      // tapping the row → /a/<token> → Accept page works without sign-in.
      // Otherwise fall back to the transaction page.
      url: d.acceptActionUrl ?? `/transactions/${d.transactionId}`,
      iconKey: 'sold',
      linkedType: 'transaction',
      linkedId: d.transactionId,
      dismissible: false,
    });
    // Firearm DEALER_TRANSFER triggers the SAPS 534 + stock register
    // + firearm-serial photo flow — we tell the seller about it up
    // front so they can prepare and the dealer can fill the form in
    // block letters at the counter (most-common cause of delay).
    const isDealerTransfer = d.shippingMethod === 'DEALER_TRANSFER';
    // COLLECTION seller hands the item over in person - no dispatch, no
    // courier. Payment releases when the buyer confirms collection.
    const isCollection = d.shippingMethod === 'COLLECTION';
    // PRIVATE_ARRANGE: seller accepts first, then both parties receive each
    // other's contact details for the in-person handover.
    const isPrivateArrange = d.shippingMethod === 'PRIVATE_ARRANGE';
    // The accept-first framing is added to the lede when we have a
    // token. The dealer-transfer SAPS-534 paragraph still appears
    // below so the seller can prepare while the firearm is still in
    // their safe (the accept step doesn't gate it — they can ready
    // the paperwork in parallel).
    const acceptLede = hasAcceptToken
      ? isPrivateArrange
        ? `<p style="margin: 0 0 14px;"><b>First — accept or decline within 48 hours.</b> Accepting sends you the buyer's contact details.</p>`
        : isCollection
          ? `<p style="margin: 0 0 14px;"><b>First - confirm you can fulfil this sale within 48 hours.</b> Tap the button below to accept or decline. This item is collected in person - the buyer's contact details are on the sale page, so arrange the handover once you've accepted.</p>`
          : `<p style="margin: 0 0 14px;"><b>First - confirm you can fulfil this sale within 48 hours.</b> Tap the button below to accept or decline. After accepting you have 5 days to dispatch.</p>`
      : '';
    const bodyText = isDealerTransfer
      ? `${acceptLede}Hi ${b(d.sellerName)}, someone has bought your listing ${b(d.listingTitle)}. Payment is being held safely by ALL Outdoor. Once you transfer the firearm to the chosen dealer, you'll need to upload 3 photos so we can verify the stock-in before releasing your payout:
<ol style="margin: 12px 0; padding-left: 22px; line-height: 1.7;">
  <li>The completed <b>SAPS 534</b> form (<b>BLOCK LETTERS ONLY</b> — our verification bot can't read cursive)</li>
  <li>The <b>last line</b> of the dealer's stock register (only your entry — no other customers' details)</li>
  <li>The <b>firearm with its serial number visible</b>, next to a slip of paper showing the order reference</li>
</ol>
<p style="margin: 8px 0; font-size: 13px; color: #666;">Ask the dealer to print in BLOCK LETTERS — that lets our automated check pass instantly. Cursive or unclear writing means a 48-hour human review before payout.</p>`
      : isPrivateArrange
        ? `${acceptLede}Hi ${b(d.sellerName)}, ${b(d.listingTitle)} sold and the payment is held by us. Meet the buyer, then tap <b>Item delivered</b> — your payout releases when they confirm receipt, or automatically 5 days after you accept.`
        : isCollection
        ? `${acceptLede}Hi ${b(d.sellerName)}, someone has bought your listing ${b(d.listingTitle)}. Payment is being held safely by ALL Outdoor. This is a <b>collection</b> sale — the buyer collects in person. Their contact details are on the sale page, so arrange the handover with them. Your payment is released as soon as the buyer confirms collection.`
        : `${acceptLede}Hi ${b(d.sellerName)}, someone has bought your listing ${b(d.listingTitle)}. Payment is being held safely by ALL Outdoor — pack and dispatch as soon as possible. Once the buyer confirms delivery — or 48 hours after delivery with no issue raised — payment will be released to you automatically.`;

    const html = this.email({
      status: { tone: 'success', label: 'New sale' },
      headline: hasAcceptToken ? 'New sale — accept or decline within 48h' : 'You have a new sale',
      body: bodyText,
      // ⚠️ THE SUBTRACTION HAS TO BE TRUE.
      //
      // This was hardcoded as "Sale price − Commission = Your payout", which
      // on a marked-up BUY NOW reads R511.97 − R40.50 = R450.00 and simply
      // does not subtract. Under that model nothing is deducted from the
      // seller at all: they asked R450 and they receive R450, because our cut
      // was added to the buyer's price. sellerBreakdown() emits the rows that
      // are actually true for the model this sale ran under.
      rows: [
        { label: 'Reference', value: d.transactionId.slice(-8).toUpperCase() },
        { label: sellerRows.grossLabel, value: formatRand(sellerRows.gross) },
        ...sellerRows.deductions.map((l) => ({
          label: l.label,
          value: '-' + formatRand(l.cents),
        })),
        { label: sellerRows.netLabel, value: formatRand(sellerRows.net) },
        {
          label: 'Shipping method',
          value: prettyShippingMethod(d.shippingMethod),
        },
      ],
      cta: hasAcceptToken
        ? { label: 'Accept or decline', url: acceptUrl }
        : { label: 'View sale', url: txUrl },
      // The model note always rides along: under the markup model a seller
      // seeing no commission row needs to know why, and under the deduct
      // model it says plainly who carried the gateway fee.
      footnote: hasAcceptToken
        ? `One-tap accept or decline — no sign-in needed. Link expires in 48 hours. ${sellerRows.note}`
        : sellerRows.note,
      preheader: `New sale — ${d.listingTitle}`,
    });
    // SMS — when we have a token URL we replace the body with the
    // accept-first copy AND include the /a/<token> URL so the seller
    // can act with one tap. Character budget tight: title truncated
    // hard so the URL fits in a single 160-char segment. When we have
    // no token, fall back to the legacy "see email" copy.
    const smsBody = hasAcceptToken
      ? isDealerTransfer
        ? `ALL Outdoor: New sale ${truncate(d.listingTitle, 24)} - R${(d.sellerPayout / 100).toFixed(0)}. Accept/decline within 48h (then 5d to dispatch): ${acceptUrl}`
        : isPrivateArrange
          ? `ALL Outdoor: New sale ${truncate(d.listingTitle, 24)} - R${(d.sellerPayout / 100).toFixed(0)}. Accept/decline within 48h (in-person handover): ${acceptUrl}`
          : isCollection
            ? `ALL Outdoor: New sale ${truncate(d.listingTitle, 24)} - R${(d.sellerPayout / 100).toFixed(0)}. Accept/decline within 48h (collection - arrange pickup): ${acceptUrl}`
            : `ALL Outdoor: New sale ${truncate(d.listingTitle, 28)} - R${(d.sellerPayout / 100).toFixed(0)}. Accept/decline within 48h: ${acceptUrl}`
      : isDealerTransfer
        ? `ALL Outdoor: New sale ${truncate(d.listingTitle, 30)} - R${(d.sellerPayout / 100).toFixed(0)}. After dealer transfer, upload 3 photos (SAPS 534 BLOCK LETTERS) to release payout. See email.`
        : isPrivateArrange
          ? `ALL Outdoor: New sale! ${truncate(d.listingTitle, 30)} - R${(d.sellerPayout / 100).toFixed(0)}. In-person handover - accept to get the buyer's contact details. See email.`
          : isCollection
            ? `ALL Outdoor: New sale! ${truncate(d.listingTitle, 36)} - R${(d.sellerPayout / 100).toFixed(0)}. Collection sale - arrange pickup with the buyer. See email.`
            : `ALL Outdoor: New sale! ${truncate(d.listingTitle, 40)} - R${(d.sellerPayout / 100).toFixed(0)} payout pending dispatch. Check email for details.`;

    // Email + SMS go together: the email is the record, the SMS carries the
    // one-tap accept link. Only those two channels are used (2026-12-07).
    const reference = `new-sale-${d.transactionId}`;
    await this.send(d.sellerEmail, 'New sale: ' + d.listingTitle, html);
    await this.sendSms(d.sellerPhone, smsBody, reference);
  }

  // ---------------------------------------------------------------
  // Seller: SAP 534 prefilled form for a firearm DEALER_TRANSFER sale
  // (Phase 3). Builds the "Transfer of Firearm Ownership" PDF prefilled
  // with the particulars we already hold (Section C = seller, Section D
  // = firearm), emails it to the seller WITH THE PDF ATTACHED, and drops
  // an action-required inbox row telling them to complete it, get it
  // dealer-stamped, and upload it back.
  //
  // FIRE-AND-FORGET + FULLY NON-THROWING. This sits on the payment path
  // (TransactionsService.markPaid → sendSaleNotifications). A PDF build
  // failure, a Resend hiccup, or a DB blip must NEVER bubble up and
  // break the payment finalisation. Everything is wrapped; the worst
  // case is the seller doesn't get the prefilled PDF and completes a
  // blank one (the dealer-transfer email from newSaleSeller already
  // tells them what's required).
  // ---------------------------------------------------------------
  async sap534ForSeller(d: {
    sellerEmail: string;
    sellerName: string;
    sellerPhone?: string | null;
    listingTitle: string;
    transactionId: string;
    orderReference: string;
    form: Saps534Data;
  }) {
    try {
      const txUrl = `${this.appUrl}/transactions/${d.transactionId}`;
      const ref = d.orderReference || d.transactionId.slice(-8).toUpperCase();

      // 1) Build the prefilled PDF. Isolated try/catch so an email still
      //    goes out (sans attachment) if the PDF build fails.
      let pdfBuffer: Buffer | null = null;
      try {
        pdfBuffer = await this.saps534.build(d.form);
      } catch (err) {
        this.logger.error(
          `sap534ForSeller: PDF build failed for tx ${d.transactionId}: ${
            err instanceof Error ? err.message : err
          } — sending email without attachment`,
        );
      }

      // 2) Email — with the PDF attached when we have one. We call
      //    Resend directly here (not the private send() helper) because
      //    send() doesn't support attachments.
      const html = this.email({
        status: { tone: 'pending', label: 'Action needed' },
        headline: 'Complete your SAPS 534 transfer form',
        body: `Hi ${b(d.sellerName)}, your firearm ${b(d.listingTitle)} has sold via licensed-dealer transfer. ${
          pdfBuffer
            ? `We've attached a <strong>SAPS 534 "Transfer of Firearm Ownership"</strong> form, pre-filled with the details we already hold (your particulars and the firearm details).`
            : `Your pre-filled <strong>SAPS 534 "Transfer of Firearm Ownership"</strong> form is ready to download from your order page (tap "View sale & upload" below, then "Download pre-filled SAPS 534").`
        }<br><br>What to do next:
<ol style="margin: 12px 0; padding-left: 22px; line-height: 1.7;">
  <li><b>Check</b> the pre-filled details and complete anything that's blank (in <b>BLOCK LETTERS</b>).</li>
  <li><b>Sign</b> the form and take it to your SAPS-licensed dealer to be completed and stamped when you hand over the firearm.</li>
  <li><b>Upload</b> a clear photo of the completed, stamped form back to ALL Outdoor so we can verify the stock-in and release your payment.</li>
</ol>
<p style="margin: 8px 0; font-size: 13px; color: #666;">Pre-filled fields are a convenience only — please double-check every value against your licence before signing. Sections for the police and the dealer have been left blank on purpose.</p>`,
        rows: [
          { label: 'Reference', value: ref },
          { label: 'Item', value: d.listingTitle },
        ],
        cta: { label: 'View sale & upload', url: txUrl },
        preheader: `Complete your SAPS 534 form for ${d.listingTitle}`,
      });

      if (this.resend) {
        try {
          const filename = `SAP534-${ref}.pdf`;
          await this.resend.emails.send({
            from: FROM,
            to: d.sellerEmail,
            subject: 'Action needed: complete your SAPS 534 form — ' + d.listingTitle,
            html,
            ...(pdfBuffer
              ? {
                  attachments: [
                    {
                      filename,
                      content: pdfBuffer.toString('base64'),
                    },
                  ],
                }
              : {}),
          });
          this.logger.debug(
            `SAPS 534 email sent → ${d.sellerEmail} (tx ${d.transactionId}, attachment=${Boolean(pdfBuffer)})`,
          );
        } catch (err) {
          this.logger.error(
            `sap534ForSeller: Resend send failed for tx ${d.transactionId}: ${
              err instanceof Error ? err.message : err
            }`,
          );
        }
      }

      // 3) In-app inbox: action-required, NOT dismissible — the seller
      //    must upload the completed form. Linked to the transaction so
      //    the dealer-verification approval clears it via resolveByEntity.
      await this.persistByEmail(d.sellerEmail, {
        category: 'SELLER',
        type: 'sap534_required',
        title: 'Complete your SAPS 534 form',
        body: `${d.listingTitle} — we've emailed a pre-filled SAPS 534. Complete it, get it dealer-stamped, and upload it back to release your payment.`,
        url: `/transactions/${d.transactionId}`,
        iconKey: 'dispatch',
        linkedType: 'transaction',
        linkedId: d.transactionId,
        dismissible: false,
      });
    } catch (err) {
      // Outermost guard — nothing in this method may ever throw into
      // the caller (markPaid is on the money path).
      this.logger.error(
        `sap534ForSeller failed for tx ${d.transactionId}: ${
          err instanceof Error ? err.message : err
        }`,
      );
    }
  }

  // ---------------------------------------------------------------
  // Buyer: seller accepted the sale (TOK-7 Phase 2)
  // ---------------------------------------------------------------
  // Closes the "Awaiting seller accept" loop on the buyer side. The
  // seller has now committed; dispatch SLA is now ticking. Buyer
  // inbox row is informational (dismissible) — the next action-required
  // event for them is "order dispatched, please confirm delivery".
  async saleAcceptedBuyer(d: {
    buyerEmail: string;
    buyerName: string;
    buyerPhone?: string | null;
    listingTitle: string;
    transactionId: string;
    dispatchDeadlineAt: Date;
    // COLLECTION accepts have no dispatch/tracking step — the buyer arranges
    // an in-person pickup and confirms collection to release the payment.
    isCollection?: boolean;
  }) {
    const txUrl = `${this.appUrl}/transactions/${d.transactionId}`;
    await this.persistByEmail(d.buyerEmail, {
      category: 'BUYER',
      type: 'sale_accepted',
      title: 'Seller accepted your order',
      body: d.isCollection
        ? `${d.listingTitle} — arrange collection with the seller`
        : `${d.listingTitle} — dispatch within 5 days`,
      url: `/transactions/${d.transactionId}`,
      iconKey: 'transaction',
      linkedType: 'transaction',
      linkedId: d.transactionId,
      dismissible: true,
    });
    const deadline = d.dispatchDeadlineAt.toLocaleDateString('en-ZA', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    });
    const html = this.email({
      status: { tone: 'success', label: 'Accepted' },
      headline: 'Seller accepted your order',
      body: d.isCollection
        ? `Hi ${b(d.buyerName)}, the seller has accepted your order for ${b(d.listingTitle)}. This is a <strong>collection</strong> item — the seller's contact details are on your order page. Arrange a pickup, and tap <strong>Confirm collection</strong> once you have the item (that releases the seller's payment).`
        : `Hi ${b(d.buyerName)}, the seller has accepted your order for ${b(d.listingTitle)} and has up to <strong>5 days</strong> to dispatch (by ${b(deadline)}). We'll SMS you the tracking reference as soon as it's on its way.`,
      cta: { label: 'View order', url: txUrl },
      preheader: `Seller accepted — ${d.listingTitle}`,
    });
    await this.send(d.buyerEmail, 'Order accepted: ' + d.listingTitle, html);
    await this.sendSms(
      d.buyerPhone,
      d.isCollection
        ? `ALL Outdoor: Seller accepted ${truncate(d.listingTitle, 40)}. Collection item — arrange pickup (seller contact is on your order page) and tap Confirm collection.`
        : `ALL Outdoor: Seller accepted ${truncate(d.listingTitle, 40)}. Dispatch within 5 days — we'll SMS the tracking ref when it ships.`,
      `sale-accepted-${d.transactionId}`,
    );
  }

  // ---------------------------------------------------------------
  // Buyer: seller REJECTED the sale, refund issued (TOK-7 Phase 2)
  // ---------------------------------------------------------------
  // The seller declined to fulfil — refund has already been fired via the
  // sale's captured rail by TransactionsService.rejectTransaction before
  // this method runs, so we just need to inform the buyer. Reason is surfaced so
  // they understand WHY (sold elsewhere, can't ship, etc.).
  async saleRejectedBuyer(d: {
    buyerEmail: string;
    buyerName: string;
    buyerPhone?: string | null;
    listingTitle: string;
    listingId: string;
    transactionId: string;
    buyerTotal: number;
    reason: string;
    // FLOW-F2 — rail-aware refund copy (P0.4 refundIssuedBuyer pattern). On
    // the live manual-EFT rail there is no card: the refund is paid by EFT
    // from the daily FNB batch, and it CANNOT be paid at all until the buyer
    // has bank details on file — in which case we must say so and link the
    // form, not promise a card reversal that will never happen.
    manualEft?: boolean;
    needsBankDetails?: boolean;
    /** Uncaptured card pre-authorisation was reversed — the buyer was never charged. */
    preauthReleased?: boolean;
  }) {
    const preauth = d.preauthReleased === true;
    const needsBank = !preauth && d.needsBankDetails === true;
    const txUrl = `${this.appUrl}/transactions/${d.transactionId}`;
    await this.persistByEmail(d.buyerEmail, {
      category: 'BUYER',
      type: 'sale_rejected',
      title: needsBank
        ? 'Sale cancelled — add your bank details for the refund'
        : preauth
          ? 'Sale cancelled — you were not charged'
          : 'Sale cancelled — refund issued',
      body: needsBank
        ? `${d.listingTitle} — add your bank details so we can EFT your ${formatRand(d.buyerTotal)} refund`
        : preauth
          ? `${d.listingTitle} — card hold released, no charge made`
          : `${d.listingTitle} — ${formatRand(d.buyerTotal)} refunded`,
      url: needsBank ? '/profile/edit' : `/transactions/${d.transactionId}`,
      iconKey: 'transaction',
      linkedType: 'transaction',
      linkedId: d.transactionId,
      dismissible: !needsBank,
    });
    const refundBody = needsBank
      ? `A full refund of ${b(formatRand(d.buyerTotal))} has been approved — but we don't have your bank details yet, so we can't pay it out. Add your bank account under Profile → Banking details and the refund goes into the next daily payment run.`
      : preauth
        ? `Your card was only pre-authorised for ${b(formatRand(d.buyerTotal))}. The hold has been released and <strong>no charge was made</strong> — there is nothing to refund. Depending on your bank, the pending hold may take a few days to disappear from your available balance.`
        : d.manualEft
          ? `A full refund of ${b(formatRand(d.buyerTotal))} will be paid by EFT to your bank account in the next daily payment run — allow 1–3 business days.`
          : `A full refund of ${b(formatRand(d.buyerTotal))} has been issued back to your card — allow ${REFUND_ETA} for it to reflect.`;
    const html = this.email({
      status: { tone: 'error', label: 'Cancelled' },
      headline: needsBank
        ? 'Sale cancelled — we need your bank details to refund you'
        : preauth
          ? 'Sale cancelled — you were not charged'
          : 'Sale cancelled — refund issued',
      body: `Hi ${b(d.buyerName)}, the seller couldn't fulfil your order for ${b(d.listingTitle)}. ${refundBody}<br><br>Seller's reason: ${b(d.reason)}<br><br>The listing has been re-activated so other buyers can grab it, but you may want to look for an alternative.`,
      rows: preauth
        ? [
            { label: 'Reference', value: d.transactionId.slice(-8).toUpperCase() },
            { label: 'Card hold', value: 'Released — no charge made' },
          ]
        : [
            { label: 'Reference', value: d.transactionId.slice(-8).toUpperCase() },
            { label: 'Refund amount', value: formatRand(d.buyerTotal) },
            {
              label: 'Refund destination',
              value: d.manualEft ? 'Your bank account (EFT)' : 'Original payment card',
            },
          ],
      cta: needsBank
        ? { label: 'Add bank details', url: `${this.appUrl}/profile/edit` }
        : { label: 'View order', url: txUrl },
      preheader: needsBank
        ? 'Action needed — add bank details for your refund'
        : preauth
          ? 'Card hold released — no charge made'
          : `Refund of ${formatRand(d.buyerTotal)} issued`,
    });
    await this.send(
      d.buyerEmail,
      (needsBank
        ? 'Action needed — refund for: '
        : preauth
          ? 'Sale cancelled — not charged: '
          : 'Sale cancelled & refunded: ') +
        d.listingTitle,
      html,
    );
    await this.sendSms(
      d.buyerPhone,
      needsBank
        ? `ALL Outdoor: Seller cancelled ${truncate(d.listingTitle, 30)}. Add your bank details at alloutdoor.co.za/profile/edit so we can EFT your R${(d.buyerTotal / 100).toFixed(0)} refund.`
        : preauth
          ? `ALL Outdoor: Sale cancelled — ${truncate(d.listingTitle, 30)}. Your card was only authorised; the hold is released and no charge was made.`
          : `ALL Outdoor: Seller cancelled ${truncate(d.listingTitle, 30)}. R${(d.buyerTotal / 100).toFixed(0)} refund on the way (${d.manualEft ? '1-3 business days' : REFUND_ETA_SMS}).`,
      `sale-rejected-${d.transactionId}`,
    );
  }

  // ---------------------------------------------------------------
  // Admin: a sale has stalled past the 48h accept window (TOK-7 Phase 2)
  // ---------------------------------------------------------------
  // Fires from TransactionsService.escalateStaleAccepts cron sweep when
  // a sale's acceptDeadlineAt has passed without seller action. Goes to
  // every admin user via the broadcast pattern.
  //
  // Inbox row only — we don't email/SMS the admins for each stalled sale
  // (would be too noisy). The stalled-queue page on /admin/command-center
  // is the canonical surface; this notification just brings it to their
  // attention next time they open the inbox.
  async saleAcceptEscalatedAdmin(d: {
    transactionId: string;
    listingTitle: string;
    sellerName: string;
  }) {
    try {
      // AdminUser is a separate model from User — admins have a userId
      // that we need to map back to a User row for the inbox to find
      // them. The persistByEmail wrapper already does this lookup.
      const admins = await this.prisma.adminUser.findMany({
        where: { isActive: true },
        select: { email: true },
      });
      for (const admin of admins) {
        await this.persistByEmail(admin.email, {
          // ACCOUNT is the "admin messages" category per schema.prisma
          // — closest match for an internal-ops escalation row.
          category: 'ACCOUNT',
          type: 'sale_accept_escalated',
          title: 'Sale stalled — seller hasn’t accepted',
          body: `${d.sellerName} — "${d.listingTitle}" (48h elapsed)`,
          url: `/admin/transactions/${d.transactionId}`,
          iconKey: 'transaction',
          linkedType: 'transaction',
          linkedId: d.transactionId,
          dismissible: false,
        });
      }
    } catch (err) {
      this.logger.error(
        `saleAcceptEscalatedAdmin failed for tx ${d.transactionId}: ${err instanceof Error ? err.message : err}`,
      );
    }
  }

  // ---------------------------------------------------------------
  // Dealer: prove the dealership and confirm the firearm is in stock
  // ---------------------------------------------------------------
  async dealerPortalRequest(d: {
    to: string;
    dealerName: string;
    listingTitle: string;
    serial: string;
    link: string;
  }) {
    const html = this.dealerPortalRequestEmail(d);
    await this.send(d.to, `Dealer stock confirmation — ${d.listingTitle}`, html);
  }

  /**
   * The dealer-form template, shared by the real invitation and the
   * admin/test send. Kept separate so a test email cannot drift from the
   * production copy.
   */
  private dealerPortalRequestEmail(d: {
    dealerName: string;
    listingTitle: string;
    serial: string;
    link: string;
  }): string {
    return this.email({
      status: { tone: 'pending', label: 'Action needed' },
      headline: 'Confirm the firearm is stocked with you',
      body:
        `Hi ${b(d.dealerName)}, ${b(d.listingTitle)} has sold through ALL Outdoor and the seller has nominated you as the stocking dealer. ` +
        `Open the secure link to upload <strong>your dealer stamp</strong> (business name, company registration number, address, contact number and SAPS dealer licence number) and the completed <strong>SAPS 350(a) &ldquo;Dealer&rsquo;s Return: Stock Received&rdquo;</strong> for this firearm. ` +
        `The firearm can only be marked as stocked with you once both have passed our check.`,
      rows: [
        { label: 'Firearm', value: d.listingTitle },
        { label: 'Serial', value: d.serial || '—' },
      ],
      cta: { label: 'Open the dealer form', url: d.link },
      footnote:
        'This link is for this sale only and expires in 14 days. If you were not expecting this, contact support.',
    });
  }

  /**
   * Send the real dealer-form template to an operator address, on demand.
   * Used by `npm run dealer-form:test` — never by the sale flow.
   */
  async sendDealerFormTest(to: string): Promise<void> {
    const email = (to ?? '').trim();
    if (!email) throw new Error('A recipient email is required.');
    await this.dealerPortalRequest({
      to: email,
      dealerName: 'Wildman Cape Gate (test dealer)',
      listingTitle: 'Example bolt-action rifle (test listing)',
      serial: 'TEST-1234',
      link: `${this.appUrl}/dealer-portal/test-preview`,
    });
  }

  // ---------------------------------------------------------------
  // Seller: dealer-verification approved (payout will release)
  // ---------------------------------------------------------------
  async dealerVerificationApproved(d: {
    sellerEmail: string;
    sellerName: string;
    sellerPhone: string | null;
    listingTitle: string;
    transactionId: string;
    sellerPayout: number;
  }) {
    const txUrl = `${this.appUrl}/transactions/${d.transactionId}`;
    const html = this.email({
      status: { tone: 'success', label: 'Verified' },
      headline: 'Dealer stock-in verified',
      body: `Hi ${b(d.sellerName)}, our verification check passed for the dealer stock-in on ${b(d.listingTitle)}. Your payout of ${b(formatRand(d.sellerPayout))} is now being released to your verified bank account — allow 2–3 business days to reflect. We've sent the buyer the dealer's contact details so they can arrange their inter-dealer transfer with you directly.`,
      rows: [
        { label: 'Reference', value: d.transactionId.slice(-8).toUpperCase() },
        { label: 'Your payout', value: formatRand(d.sellerPayout) },
      ],
      cta: { label: 'View transaction', url: txUrl },
      preheader: 'Dealer verification approved — payout released',
    });
    await this.send(
      d.sellerEmail,
      'Dealer verification approved: ' + d.listingTitle,
      html,
    );
    await this.sendSms(
      d.sellerPhone,
      `ALL Outdoor: Dealer stock-in approved for ${truncate(d.listingTitle, 30)}. Payout R${(d.sellerPayout / 100).toFixed(0)} on the way (2-3 days).`,
      `dv-approved-${d.transactionId}`,
    );
  }

  // ---------------------------------------------------------------
  // Buyer: firearm stocked at dealer — ALL Outdoor's job is done.
  // Sent the moment dealer verification approves. Includes the
  // dealer's name + address + phone so the buyer knows where their
  // firearm is and can arrange the inter-dealer transfer (or
  // collection) directly with the seller.
  // ---------------------------------------------------------------
  async firearmStockedAtDealerBuyer(d: {
    buyerEmail: string;
    buyerName: string;
    buyerPhone: string | null;
    listingTitle: string;
    transactionId: string;
    dealerName: string;
    dealerAddress: string;
    dealerPhone: string;
    sellerName: string;
  }) {
    const txUrl = `${this.appUrl}/transactions/${d.transactionId}`;
    const html = this.email({
      status: { tone: 'success', label: 'Dealer-stocked' },
      headline: 'Your firearm has been booked into stock',
      body: `Hi ${b(d.buyerName)}, the seller (${b(d.sellerName)}) has dropped ${b(d.listingTitle)} with their SAPS-licensed dealer and we've verified the SAPS 534 + stock-register paperwork. The firearm is now legally in the dealer's stock register at the address below. We've released the funds to the seller — ALL Outdoor's part of this transaction is done. From here, please liaise with the seller directly to arrange the inter-dealer transfer to your own dealer (or your preferred collection method).`,
      rows: [
        { label: 'Reference', value: d.transactionId.slice(-8).toUpperCase() },
        { label: 'Dealer name', value: d.dealerName },
        { label: 'Dealer address', value: d.dealerAddress },
        { label: 'Dealer phone', value: d.dealerPhone },
      ],
      cta: { label: 'View transaction', url: txUrl },
      preheader: `Your firearm is at ${truncate(d.dealerName, 60)}`,
    });
    await this.send(
      d.buyerEmail,
      'Firearm stocked at dealer: ' + d.listingTitle,
      html,
    );
    await this.sendSms(
      d.buyerPhone,
      `ALL Outdoor: Your ${truncate(d.listingTitle, 25)} is booked into stock at ${truncate(d.dealerName, 30)} (${d.dealerPhone}). Contact the seller to arrange your transfer.`,
      `stocked-${d.transactionId}`,
      {
      },
    );
  }

  // ---------------------------------------------------------------
  // Seller: dealer-verification rejected — must reshoot
  // ---------------------------------------------------------------
  async dealerVerificationRejected(d: {
    sellerEmail: string;
    sellerName: string;
    sellerPhone: string | null;
    listingTitle: string;
    transactionId: string;
    reason?: string;
    /**
     * One sentence per field that failed the dealer stamp / SAPS 350(a)
     * check. The seller cannot fix what we do not name, and the dealer is the
     * one who has to correct the paperwork.
     */
    issues?: string[];
  }) {
    const txUrl = `${this.appUrl}/transactions/${d.transactionId}/dealer-verification`;
    const issues = (d.issues ?? []).filter((i) => i && i.trim());
    // In-app inbox: action-required — seller must reshoot photos.
    // Cleared when DealerVerificationService transitions the verification
    // to APPROVED → resolveByEntity('transaction', txId).
    await this.persistByEmail(d.sellerEmail, {
      category: 'SELLER',
      type: 'dealer_verification_rejected',
      title: 'Dealer photos need reshoot',
      body: `${d.listingTitle}${d.reason ? ` — ${d.reason}` : ''}`,
      url: `/transactions/${d.transactionId}/dealer-verification`,
      iconKey: 'dispatch',
      linkedType: 'transaction',
      linkedId: d.transactionId,
      dismissible: false,
    });
    const reasonLine = d.reason
      ? `<p style="margin: 8px 0;"><b>Admin note:</b> ${d.reason}</p>`
      : '';
    const issuesBlock = issues.length
      ? `<p style="margin: 12px 0 4px;"><b>What did not match:</b></p><ul style="margin: 0 0 8px; padding-left: 18px;">${issues
          .map((issue) => `<li>${issue}</li>`)
          .join('')}</ul>`
      : '';
    const html = this.email({
      status: { tone: 'pending', label: 'Reshoot needed' },
      headline: 'Dealer verification — please reshoot',
      body: `Hi ${b(d.sellerName)}, our verification check couldn't approve the dealer paperwork for ${b(d.listingTitle)}.${reasonLine}${issuesBlock}<p style="margin-top: 10px;">Ask the dealer to correct the item(s) above and upload the dealer stamp and the completed <b>SAPS 350(a)</b> ("Dealer's Return: Stock Received") again. The firearm cannot be marked as stocked — and your payout cannot be released — until the stamp and the 350(a) both pass.</p>`,
      cta: { label: 'Upload photos again', url: txUrl },
      preheader: 'Reshoot dealer photos',
    });
    await this.send(
      d.sellerEmail,
      'Dealer verification needs reshoot: ' + d.listingTitle,
      html,
    );
    await this.sendSms(
      d.sellerPhone,
      `ALL Outdoor: Dealer photos rejected for ${truncate(d.listingTitle, 28)}. Most common cause: SAPS 534 not in BLOCK LETTERS. Reshoot needed.`,
      `dv-rejected-${d.transactionId}`,
    );
  }

  // ---------------------------------------------------------------
  // Buyer: item dispatched
  // ---------------------------------------------------------------
  async itemDispatched(d: DispatchDetails) {
    // In-app + push only. Bob Go owns the buyer's shipping messages; this
    // path covers a manual dispatch, so the row is all we add.
    await this.persistByEmail(d.buyerEmail, {
      category: 'BUYER',
      type: 'order_dispatched',
      title: 'Your order is on the way',
      body: `${d.listingTitle} — ${prettyCourier(d.shippingMethod)} ${d.trackingReference ?? ''}`.trim(),
      url: `/transactions/${d.transactionId}`,
      iconKey: 'dispatch',
      linkedType: 'transaction',
      linkedId: d.transactionId,
      dismissible: false,
    });
  }

  // ---------------------------------------------------------------
  // Buyer: firearm DEALER_TRANSFER hand-over (the DT counterpart of
  // itemDispatched above). A firearm never travels by courier and the
  // buyer has no confirm-delivery step — payment releases when the
  // seller's dealer stock-in verification passes. Tells the buyer the
  // seller has transferred the firearm to their licensed dealer and
  // what happens next. Informational (no action required yet), so it
  // is email + SMS with no action-required inbox row.
  // ---------------------------------------------------------------
  async firearmHandedToDealerBuyer(d: DispatchDetails) {
    const txUrl = `${this.appUrl}/transactions/${d.transactionId}`;
    const html = this.email({
      status: { tone: 'pending', label: 'Dealer transfer' },
      headline: 'Your firearm has been transferred to the dealer',
      body: `Hi ${b(d.buyerName)}, the seller of ${b(d.listingTitle)} has transferred the firearm to their SAPS-licensed dealer. The seller now uploads the SAPS 534 + dealer stock-in paperwork, and once we've verified the firearm is booked into the dealer's stock, the funds are released to the seller. You'll get the dealer's contact details at that point so you can arrange the inter-dealer transfer to your own dealer.`,
      rows: [
        { label: 'Reference', value: d.transactionId.slice(-8).toUpperCase() },
        { label: 'Hand-over', value: 'Dealer transfer' },
      ],
      cta: { label: 'View order', url: txUrl },
      preheader: `Firearm transferred to the dealer — ${d.listingTitle}`,
    });
    await this.send(
      d.buyerEmail,
      'Firearm transferred to the dealer: ' + d.listingTitle,
      html,
    );
    await this.sendSms(
      d.buyerPhone,
      `ALL Outdoor: ${truncate(d.listingTitle, 30)} has been transferred to the seller's licensed dealer. We'll verify the stock-in, then release the funds and send you the dealer's details: ${txUrl}`,
      `dt-handover-${d.transactionId}`,
    );
  }

  // ---------------------------------------------------------------
  // Seller: payment released
  // ---------------------------------------------------------------
  async paymentReleasedSeller(d: {
    sellerEmail: string;
    sellerName: string;
    sellerPhone?: string | null;
    listingTitle: string;
    sellerPayout: number;
    transactionId: string;
    /**
     * True for the 48h automatic release. The buyer did NOT confirm delivery;
     * the review window expired with no issue raised. Copy must not claim the
     * buyer confirmed.
     */
    auto?: boolean;
  }) {
    const txUrl = `${this.appUrl}/transactions/${d.transactionId}`;
    // In-app inbox: informational — dismissible.
    await this.persistByEmail(d.sellerEmail, {
      category: 'SELLER',
      type: 'payment_released',
      title: 'Funds released',
      body: `${formatRand(d.sellerPayout)} on its way to your bank (${d.listingTitle})`,
      url: `/transactions/${d.transactionId}`,
      iconKey: 'transaction',
      linkedType: 'transaction',
      linkedId: d.transactionId,
      dismissible: true,
    });
    const html = this.email({
      status: { tone: 'success', label: 'Payment released' },
      headline: 'Payment released',
      body: d.auto
        ? `Hi ${b(d.sellerName)}, the 48-hour review window after delivery of ${b(d.listingTitle)} ended with no issue raised. Your payout of ${b(formatRand(d.sellerPayout))} will be processed within 2–3 business days.`
        : `Hi ${b(d.sellerName)}, the buyer has confirmed delivery of ${b(d.listingTitle)}. Your payout of ${b(formatRand(d.sellerPayout))} will be processed within 2–3 business days.`,
      rows: [
        { label: 'Reference', value: d.transactionId.slice(-8).toUpperCase() },
        { label: 'Your payout', value: formatRand(d.sellerPayout) },
        { label: 'Date', value: formatDateShort(new Date()) },
      ],
      cta: { label: 'View sale', url: `${this.appUrl}/dashboard` },
      preheader: `Payout of ${formatRand(d.sellerPayout)} on the way`,
    });
    await this.send(
      d.sellerEmail,
      'Payout confirmed — ' + d.listingTitle,
      html,
    );
    await this.sendSms(
      d.sellerPhone,
      `ALL Outdoor: Payout of R${(d.sellerPayout / 100).toFixed(0)} for ${truncate(d.listingTitle, 40)} is on the way. Allow 2-3 business days.`,
      `payout-${d.transactionId}`,
      {
      },
    );
  }

  // ---------------------------------------------------------------
  // Seller: payout actually paid — remittance advice attached
  // ---------------------------------------------------------------
  // Fires when the bank payout completes (Transaction.paidOutAt). The PDF is
  // attached; the same document is downloadable from /my/earnings and
  // /transactions/:id/remittance, so a failed attachment is recoverable.
  async payoutRemittanceReadySeller(d: {
    sellerEmail: string;
    sellerName: string;
    listingTitle: string;
    sellerPayout: number;
    reference: string | null;
    transactionId: string;
    pdf: Uint8Array;
    filename: string;
  }) {
    const url = `${this.appUrl}/my/earnings`;
    const html = this.email({
      status: { tone: 'success', label: 'Paid out' },
      headline: 'Your payout has been paid',
      body: `Hi ${b(d.sellerName)}, ${b(formatRand(d.sellerPayout))} for ${b(d.listingTitle)} has been paid to your bank account. Your remittance advice is attached — keep it as the record of this payment.`,
      rows: [
        {
          label: 'Reference',
          value: d.reference ?? d.transactionId.slice(-8).toUpperCase(),
        },
        { label: 'Amount paid', value: formatRand(d.sellerPayout) },
      ],
      cta: { label: 'Download it again', url },
      preheader: `Payout of ${formatRand(d.sellerPayout)} paid to your bank`,
    });
    await this.send(d.sellerEmail, 'Payout paid — ' + d.listingTitle, html, [
      { filename: d.filename, content: Buffer.from(d.pdf) },
    ]);
  }

  // ---------------------------------------------------------------
  // Seller: shipment booked by the platform (P5.2)
  // ---------------------------------------------------------------
  // Fires when the seller accepts a courier sale and we've booked the
  // carrier. Carries everything the seller needs to hand the parcel over:
  // the waybill, the collection PIN (if one was issued), a link to print the
  // label, and the explicit "can't print? write the waybill on the parcel"
  // fallback. SMS + email + action-required inbox row.
  async shipmentBooked(d: {
    sellerEmail: string;
    sellerName: string;
    sellerPhone?: string | null;
    listingTitle: string;
    transactionId: string;
    trackingReference: string;
    dropoffPin?: string | null;
  }) {
    // In-app only. Bob Go owns every shipping message: it emails the seller
    // the PDF waybill at creation and sends the tracking updates. AllOutdoor
    // must not also send email/SMS here or the seller gets doubles.
    await this.persistByEmail(d.sellerEmail, {
      category: 'SELLER',
      type: 'shipment_booked',
      title: 'Ship your sale',
      body: `${d.listingTitle} — waybill ${d.trackingReference}${d.dropoffPin ? `, PIN ${d.dropoffPin}` : ''}`,
      url: `/transactions/${d.transactionId}`,
      iconKey: 'dispatch',
      linkedType: 'transaction',
      linkedId: d.transactionId,
      // ⚠️ DISMISSIBLE, BUT STILL PUSHED (operator, 2026-12-03). This row used
      // to be action-required and unclosable, which left a seller staring at
      // "Ship your sale · Action needed" on a parcel the COURIER had already
      // collected: the carrier webhook moves the shipping status but never went
      // through confirmDispatch, which was the only thing that resolved this
      // row. The normal path now clears it too (ShippingService
      // .applyShippingUpdate resolves `shipment_booked` on any forward move),
      // and this flag is the escape hatch for the case that misses — a seller
      // can always clear a stale reminder.
      //
      // forcePush restores the phone buzz that `dismissible: false` used to
      // imply: push fires only for action-required rows, so a plain
      // dismissible:true would have silently stopped telling sellers to ship.
      dismissible: true,
      forcePush: true,
    });
  }

  // ---------------------------------------------------------------
  // Seller: parcel collected by the courier (P5.2)
  // ---------------------------------------------------------------
  async sellerParcelCollected(d: {
    sellerEmail: string;
    sellerName: string;
    sellerPhone?: string | null;
    listingTitle: string;
    transactionId: string;
  }) {
    // In-app only — Bob Go sends the seller the collection update.
    await this.persistByEmail(d.sellerEmail, {
      category: 'SELLER',
      type: 'shipment_collected',
      title: 'Parcel collected',
      body: `The courier has collected ${d.listingTitle}.`,
      url: `/transactions/${d.transactionId}`,
      iconKey: 'dispatch',
      linkedType: 'transaction',
      linkedId: d.transactionId,
      dismissible: true,
    });
  }

  // ---------------------------------------------------------------
  // Seller: parcel delivered to the buyer (P5.2)
  // ---------------------------------------------------------------
  async sellerParcelDelivered(d: {
    sellerEmail: string;
    sellerName: string;
    sellerPhone?: string | null;
    listingTitle: string;
    transactionId: string;
  }) {
    // In-app only — Bob Go sends the seller the delivery update.
    await this.persistByEmail(d.sellerEmail, {
      category: 'SELLER',
      type: 'shipment_delivered_seller',
      title: 'Delivered to buyer',
      body: `${d.listingTitle} was delivered. Payout follows once the buyer confirms — or automatically 48 hours after delivery if they don't confirm or report non-delivery.`,
      url: `/transactions/${d.transactionId}`,
      iconKey: 'transaction',
      linkedType: 'transaction',
      linkedId: d.transactionId,
      dismissible: true,
    });
  }

  // ---------------------------------------------------------------
  // Seller: automatic shipment booking failed (P5.2)
  // ---------------------------------------------------------------
  // Sent when the platform couldn't auto-book the courier (carrier down,
  // bad address, etc). The seller can still ship — they just arrange it
  // manually and enter the tracking number on the order page.
  async shipmentBookingFailed(d: {
    sellerEmail: string;
    sellerName: string;
    sellerPhone?: string | null;
    listingTitle: string;
    transactionId: string;
  }) {
    // In-app + push only — Bob Go has no shipment to notify because the
    // booking never succeeded. AllOutdoor still must not email/SMS it.
    await this.persistByEmail(d.sellerEmail, {
      category: 'SELLER',
      type: 'shipment_booking_failed',
      title: 'Action needed: arrange dispatch',
      body: `We couldn't auto-book the courier for ${d.listingTitle}. Book it yourself and enter the tracking number.`,
      url: `/transactions/${d.transactionId}`,
      iconKey: 'dispatch',
      linkedType: 'transaction',
      linkedId: d.transactionId,
      dismissible: false,
    });
  }

  // ---------------------------------------------------------------
  // Buyer: refund issued
  // ---------------------------------------------------------------
  async refundIssuedBuyer(d: {
    buyerEmail: string;
    buyerName: string;
    buyerPhone?: string | null;
    listingTitle: string;
    buyerTotal: number;
    transactionId: string;
    note?: string | null;
    // P0.4 — manual rail: the refund is paid by EFT in the next payout
    // run, and if the buyer has never given banking details we must ASK
    // for them or the batch silently skips the row forever.
    manualEft?: boolean;
    needsBankDetails?: boolean;
    /** Uncaptured card pre-authorisation was reversed — the buyer was never charged. */
    preauthReleased?: boolean;
  }) {
    const preauth = d.preauthReleased === true;
    const needsBank = !preauth && d.needsBankDetails === true;
    const txUrl = `${this.appUrl}/transactions/${d.transactionId}`;
    const bankUrl = `${this.appUrl}/profile/edit`;
    // In-app inbox. When bank details are missing this is ACTION-REQUIRED,
    // not informational — the refund cannot be paid until they add them.
    await this.persistByEmail(d.buyerEmail, {
      category: 'BUYER',
      type: 'refund_issued',
      title: needsBank
        ? 'Refund approved — add your bank details'
        : preauth
          ? 'Card hold released — no charge made'
          : 'Refund issued',
      body: needsBank
        ? `${formatRand(d.buyerTotal)} refund approved for ${d.listingTitle}. Add your banking details so we can pay it by EFT.`
        : preauth
          ? `${formatRand(d.buyerTotal)} card authorisation released for ${d.listingTitle}. No charge was made.`
          : `${formatRand(d.buyerTotal)} refunded for ${d.listingTitle}. Allow ${d.manualEft ? '1–3 business days' : REFUND_ETA}.`,
      url: needsBank ? '/profile/edit' : `/transactions/${d.transactionId}`,
      iconKey: 'transaction',
      linkedType: 'transaction',
      linkedId: d.transactionId,
      dismissible: !needsBank,
    });
    const body = needsBank
      ? `Hi ${b(d.buyerName)}, a refund of ${b(formatRand(d.buyerTotal))} for ${b(d.listingTitle)} has been approved. We pay refunds by EFT into your bank account, and we don't have your banking details yet — please add them under Profile → Edit so the refund can be paid in the next payout run.` +
        (d.note ? `<br><br>Note from admin: ${b(d.note)}` : '')
      : preauth
        ? `Hi ${b(d.buyerName)}, the card authorisation for ${b(d.listingTitle)} has been released. Your card was only pre-authorised — <strong>no charge was made</strong>. Depending on your bank, the pending hold may take a few days to disappear from your available balance.` +
          (d.note ? `<br><br>Note from admin: ${b(d.note)}` : '')
        : `Hi ${b(d.buyerName)}, a refund of ${b(formatRand(d.buyerTotal))} for ${b(d.listingTitle)} has been issued. Please allow ${d.manualEft ? '1–3 business days' : REFUND_ETA} for it to appear on your statement.` +
          (d.note ? `<br><br>Note from admin: ${b(d.note)}` : '');
    const html = this.email({
      status: needsBank
        ? { tone: 'pending', label: 'Action needed' }
        : preauth
          ? { tone: 'success', label: 'Released' }
          : { tone: 'success', label: 'Refunded' },
      headline: needsBank
        ? 'Refund approved — we need your bank details'
        : preauth
          ? 'Card hold released — no charge made'
          : 'Refund issued',
      body,
      rows: preauth
        ? [
            { label: 'Reference', value: d.transactionId.slice(-8).toUpperCase() },
            { label: 'Authorisation', value: 'Released — no charge made' },
          ]
        : [
            { label: 'Reference', value: d.transactionId.slice(-8).toUpperCase() },
            { label: 'Amount', value: formatRand(d.buyerTotal) },
            {
              label: 'Refund destination',
              value: d.manualEft ? 'Your bank account (EFT)' : 'Original payment card',
            },
          ],
      cta: needsBank
        ? { label: 'Add banking details', url: bankUrl }
        : { label: 'View order', url: txUrl },
      preheader: needsBank
        ? `Add bank details to receive your ${formatRand(d.buyerTotal)} refund`
        : preauth
          ? 'Card hold released — no charge made'
          : `Refund of ${formatRand(d.buyerTotal)} issued`,
    });
    await this.send(
      d.buyerEmail,
      (needsBank
        ? 'Action needed: refund — '
        : preauth
          ? 'Card hold released — no charge: '
          : 'Refund issued — ') + d.listingTitle,
      html,
    );
    // Refunds are financial events — per CLAUDE.md every notifiable
    // event fires BOTH SMS + email. Skips silently if buyerPhone is
    // null (legacy buyer rows from before the phone-capture flow).
    if (d.buyerPhone) {
      await this.sendSms(
        d.buyerPhone,
        needsBank
          ? `ALL Outdoor: R${(d.buyerTotal / 100).toFixed(0)} refund approved for ${truncate(d.listingTitle, 30)}. Add your bank details on your profile so we can pay it: ${this.appUrl}/profile/edit`
          : preauth
            ? `ALL Outdoor: Card hold released for ${truncate(d.listingTitle, 40)} — no charge was made.`
            : `ALL Outdoor: Refund of R${(d.buyerTotal / 100).toFixed(0)} for ${truncate(d.listingTitle, 40)} issued. Allow ${d.manualEft ? '1-3 business days' : REFUND_ETA_SMS}.`,
        `refund-${d.transactionId}`,
      );
    }
  }

  // ---------------------------------------------------------------
  // Seller: marketplace video review outcome
  // ---------------------------------------------------------------
  async listingVideoApproved(d: {
    sellerEmail: string;
    sellerName: string;
    listingTitle: string;
    listingId: string;
  }) {
    const listingUrl = `${this.appUrl}/listings/${d.listingId}`;
    await this.persistByEmail(d.sellerEmail, {
      category: 'SELLER',
      type: 'listing_video_approved',
      title: 'Video approved',
      body: `The video on ${d.listingTitle} is now visible.`,
      url: `/listings/${d.listingId}`,
      iconKey: 'sold',
      linkedType: 'listing',
      linkedId: d.listingId,
      dismissible: true,
    });
    const html = this.email({
      status: { tone: 'success', label: 'Approved' },
      headline: 'Video approved',
      body: `Hi ${b(d.sellerName)}, the video on your listing ${b(d.listingTitle)} has been reviewed and is now visible.`,
      cta: { label: 'View listing', url: listingUrl },
      preheader: `${d.listingTitle} video is live`,
    });
    await this.send(d.sellerEmail, 'Video approved: ' + d.listingTitle, html);
  }

  async listingVideoRejected(d: {
    sellerEmail: string;
    sellerName: string;
    listingTitle: string;
    listingId: string;
    reason: string;
  }) {
    const editUrl = `${this.appUrl}/listings/${d.listingId}/edit`;
    await this.persistByEmail(d.sellerEmail, {
      category: 'SELLER',
      type: 'listing_video_rejected',
      title: 'Video not approved',
      body: `${d.listingTitle} — ${d.reason}`,
      url: `/listings/${d.listingId}/edit`,
      iconKey: 'sold',
      linkedType: 'listing',
      linkedId: d.listingId,
      dismissible: true,
    });
    const html = this.email({
      status: { tone: 'error', label: 'Not approved' },
      headline: 'Video not approved',
      body: `Hi ${b(d.sellerName)}, the video on your listing ${b(d.listingTitle)} was not approved. Reason: ${b(d.reason)}<br><br>Your listing is still live with its photos. You can upload another video from the edit page.`,
      cta: { label: 'Edit listing', url: editUrl },
      preheader: `${d.listingTitle} video was not approved`,
    });
    await this.send(
      d.sellerEmail,
      'Video not approved: ' + d.listingTitle,
      html,
    );
  }

  // ---------------------------------------------------------------
  // Seller: listing approved
  // ---------------------------------------------------------------

  /**
   * One-time welcome / account-confirmed email. Claimed after a successful
   * verification so overlapping verification requests and later logins can
   * never send it twice. Fail-open: mail problems never block sign-in.
   */
  async welcomeNewMember(userId: string): Promise<boolean> {
    try {
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          email: true,
          username: true,
          firstName: true,
          emailVerifiedAt: true,
          accountClosedAt: true,
          isBanned: true,
          notifyEmailEnabled: true,
          welcomeEmailSentAt: true,
        },
      });
      if (
        !user?.email ||
        !user.emailVerifiedAt ||
        user.accountClosedAt ||
        user.isBanned ||
        user.notifyEmailEnabled === false ||
        user.welcomeEmailSentAt
      ) {
        return false;
      }
      const claim = await this.prisma.user.updateMany({
        where: {
          id: user.id,
          welcomeEmailSentAt: null,
          emailVerifiedAt: { not: null },
          accountClosedAt: null,
          isBanned: false,
          notifyEmailEnabled: true,
        },
        data: { welcomeEmailSentAt: new Date() },
      });
      if (claim.count !== 1) return false;

      const name = user.firstName?.trim() || user.username || 'there';
      const html = this.welcomeEmailHtml(name);
      await this.send(
        user.email,
        `Welcome to ${BRAND_NAME} — your account is ready`,
        html,
      );
      return true;
    } catch (err) {
      this.logger.error(
        `Welcome email for ${userId} failed: ${(err as Error).message}`,
      );
      return false;
    }
  }

  private welcomeEmailHtml(name: string): string {
    const siteUrl = this.appUrl.replace(/\/+$/, '');
    const shareUrl = whatsappShareUrl(welcomeShareMessage(siteUrl));
    return this.email({
      status: { tone: 'success', label: 'Account confirmed' },
      headline: `Welcome to ${BRAND_NAME}`,
      body:
        `Hi ${b(name)}, your email is verified and your account is ready. ` +
        `Browse new and secondhand outdoor gear, or list something you no longer need.<br><br>` +
        `<strong>Know someone who loves the outdoors?</strong> Send them a link and ` +
        `<a href="${escapeHtml(shareUrl)}" style="color:${TOKEN.textPrimary} !important;text-decoration:underline;">share ${BRAND_NAME} on WhatsApp</a>. ` +
        `You choose the contact in WhatsApp.`,
      cta: { label: 'Share ALL Outdoor on WhatsApp', url: shareUrl },
      footnote: `Or start browsing at <a href="${escapeHtml(siteUrl)}" style="color:${TOKEN.textSecondary} !important;">${escapeHtml(siteUrl)}</a>.`,
      preheader: 'Your account is ready — come and see what’s on ALL Outdoor.',
    });
  }

  /**
   * Send the enhanced "first listing live" email ONLY if this is genuinely
   * the seller's first live listing. Callers may invoke this opportunistically
   * (after approval, first photo, edit to ACTIVE); the User claim makes it
   * exactly-once and NOT-READY defers a photo-less approval until its photo.
   */
  async firstListingLive(listingId: string): Promise<void> {
    const outcome = await this.sendFirstListingLiveIfFirst(listingId);
    if (outcome === 'error') {
      this.logger.warn(
        `First-listing-live email for ${listingId} was not sent this time`,
      );
    }
  }

  private async sendFirstListingLiveIfFirst(
    listingId: string,
  ): Promise<'sent' | 'not-first' | 'not-ready' | 'suppressed' | 'error'> {
    try {
      const listing = await this.prisma.listing.findUnique({
        where: { id: listingId },
        select: {
          id: true,
          title: true,
          status: true,
          seller: {
            select: {
              id: true,
              email: true,
              firstName: true,
              username: true,
              notifyEmailEnabled: true,
              accountClosedAt: true,
              isBanned: true,
              welcomeEmailSentAt: true,
              firstListingLiveEmailSentAt: true,
            },
          },
          images: {
            where: { isPrimary: true },
            select: { id: true },
            take: 1,
          },
        },
      });
      if (!listing?.seller) return 'not-ready';
      const seller = listing.seller;
      if (seller.firstListingLiveEmailSentAt) return 'not-first';
      if (listing.status !== 'ACTIVE' || listing.images.length === 0)
        return 'not-ready';
      if (
        !seller.email ||
        seller.notifyEmailEnabled === false ||
        seller.accountClosedAt ||
        seller.isBanned
      ) {
        return 'suppressed';
      }

      const now = new Date();
      const claim = await this.prisma.user.updateMany({
        where: {
          id: seller.id,
          firstListingLiveEmailSentAt: null,
          notifyEmailEnabled: true,
          accountClosedAt: null,
          isBanned: false,
        },
        data: { firstListingLiveEmailSentAt: now },
      });
      if (claim.count !== 1) return 'not-first';
      // A seller who first lists after signup already got the welcome; this
      // closes that loop for existing non-sellers before the catch-up runs.
      if (!seller.welcomeEmailSentAt) {
        await this.prisma.user
          .updateMany({
            where: { id: seller.id, welcomeEmailSentAt: null },
            data: { welcomeEmailSentAt: now },
          })
          .catch(() => undefined);
      }

      const name = seller.firstName?.trim() || seller.username || 'there';
      const html = this.listingLiveEmailHtml(name, listing.title, listing.id, true);
      await this.persistByEmail(seller.email, {
        category: 'SELLER',
        type: 'listing_approved',
        title: 'Your first listing is live',
        body: `${listing.title} is now live on the marketplace.`,
        url: `/listings/${listing.id}`,
        iconKey: 'sold',
        linkedType: 'listing',
        linkedId: listing.id,
        dismissible: true,
      });
      await this.send(
        seller.email,
        'Your first listing is live on ALL Outdoor',
        html,
      );
      return 'sent';
    } catch (err) {
      this.logger.error(
        `First-listing-live check for ${listingId} failed: ${(err as Error).message}`,
      );
      return 'error';
    }
  }

  private listingLiveEmailHtml(
    name: string,
    listingTitle: string,
    listingId: string,
    first: boolean,
  ): string {
    const siteUrl = this.appUrl.replace(/\/+$/, '');
    const listingUrl = `${siteUrl}/listings/${listingId}`;
    const shareUrl = whatsappShareUrl(listingShareMessage(listingTitle, listingUrl));
    return this.email({
      status: { tone: 'success', label: 'Live' },
      headline: first ? 'Your first listing is live' : 'Your listing is live',
      body:
        `Hi ${b(name)}, ${first ? 'your first listing' : 'your listing'} ` +
        `${b(listingTitle)} is now live on ${BRAND_NAME}.<br><br>` +
        `<strong>Know someone who might be interested?</strong> ` +
        `<a href="${escapeHtml(shareUrl)}" style="color:${TOKEN.textPrimary} !important;text-decoration:underline;">Share it on WhatsApp</a> ` +
        `and choose who to send it to.`,
      cta: { label: 'View your listing', url: listingUrl },
      footnote: `Your listing link: <a href="${escapeHtml(listingUrl)}" style="color:${TOKEN.textSecondary} !important;">${escapeHtml(listingUrl)}</a>`,
      preheader: `${first ? 'Your first listing is' : 'Your listing is'} live on ${BRAND_NAME}`,
    });
  }

  /**
   * One-time catch-up for existing verified customers. Dry-run by default;
   * --apply claims each recipient and sends at a deliberately gentle pace.
   * This is the operator-approved exception to marketing opt-in; ongoing
   * campaigns still require marketingConsentAt.
   */
  async sendExistingCustomerCatchup(
    opts: { apply?: boolean; limit?: number } = {},
  ): Promise<{
    dryRun: boolean;
    scanned: number;
    welcome: number;
    listing: number;
    skipped: number;
  }> {
    const apply = opts.apply === true;
    if (apply && !this.resend) {
      throw new Error(
        'RESEND_API_KEY is not set — refusing to mark catch-up emails sent',
      );
    }
    const limit = Math.min(Math.max(Math.floor(opts.limit ?? 100), 1), 1000);
    const users = await this.prisma.user.findMany({
      where: {
        emailVerifiedAt: { not: null },
        accountClosedAt: null,
        isBanned: false,
        notifyEmailEnabled: true,
        welcomeEmailSentAt: null,
      },
      orderBy: { createdAt: 'asc' },
      take: limit,
      select: {
        id: true,
        email: true,
        firstName: true,
        username: true,
        listings: {
          where: {
            status: 'ACTIVE',
            images: { some: { isPrimary: true } },
          },
          orderBy: [{ listedAt: 'desc' }, { createdAt: 'desc' }],
          take: 1,
          select: { id: true, title: true },
        },
      },
    });

    let welcome = 0;
    let listing = 0;
    let skipped = 0;
    for (const u of users) {
      if (!u.email) {
        skipped += 1;
        continue;
      }
      const live = u.listings[0] ?? null;
      if (!apply) {
        if (live) listing += 1;
        else welcome += 1;
        continue;
      }
      const now = new Date();
      const claim = await this.prisma.user.updateMany({
        where: {
          id: u.id,
          welcomeEmailSentAt: null,
          emailVerifiedAt: { not: null },
          accountClosedAt: null,
          isBanned: false,
          notifyEmailEnabled: true,
        },
        data: { welcomeEmailSentAt: now },
      });
      if (claim.count !== 1) {
        skipped += 1;
        continue;
      }
      const name = u.firstName?.trim() || u.username || 'there';
      if (live) {
        // Defensive for a listing that went live before the migration
        // backfill or between deploy and catch-up.
        await this.prisma.user
          .updateMany({
            where: { id: u.id, firstListingLiveEmailSentAt: null },
            data: { firstListingLiveEmailSentAt: now },
          })
          .catch(() => undefined);
        await this.send(
          u.email,
          `Your listing is live on ${BRAND_NAME}`,
          this.listingLiveEmailHtml(name, live.title, live.id, false),
        );
        listing += 1;
      } else {
        await this.send(
          u.email,
          `Welcome to ${BRAND_NAME} — your account is ready`,
          this.welcomeEmailHtml(name),
        );
        welcome += 1;
      }
      // Keep batches gentle on Resend and the mailbox providers.
      await new Promise((resolve) => setTimeout(resolve, 600));
    }
    return { dryRun: !apply, scanned: users.length, welcome, listing, skipped };
  }

  async listingApproved(d: ListingDecisionDetails) {
    // A qualifying first listing gets the enhanced first-live email instead
    // of this generic approval mail. NOT-READY defers it until its first
    // photo. Suppressed/duplicate cases fall through so the existing in-app
    // notification is still recorded; send() enforces the email preference.
    const first = await this.sendFirstListingLiveIfFirst(d.listingId);
    if (first === 'sent' || first === 'not-ready') {
      return;
    }
    const listingUrl = `${this.appUrl}/listings/${d.listingId}`;
    // In-app inbox: informational — dismissible.
    await this.persistByEmail(d.sellerEmail, {
      category: 'SELLER',
      type: 'listing_approved',
      title: 'Listing approved',
      body: `${d.listingTitle} is now live on the marketplace.`,
      url: `/listings/${d.listingId}`,
      iconKey: 'sold',
      linkedType: 'listing',
      linkedId: d.listingId,
      dismissible: true,
    });
    const html = this.email({
      status: { tone: 'success', label: 'Approved' },
      headline: 'Listing approved',
      body: `Hi ${b(d.sellerName)}, your listing ${b(d.listingTitle)} has been reviewed and approved. It is now live on the marketplace.`,
      cta: { label: 'View listing', url: listingUrl },
      preheader: `${d.listingTitle} is live`,
    });
    await this.send(d.sellerEmail, 'Listing approved: ' + d.listingTitle, html);
  }

  // ---------------------------------------------------------------
  // Seller: listing rejected
  // ---------------------------------------------------------------
  async listingRejected(d: ListingDecisionDetails) {
    const editUrl = `${this.appUrl}/listings/${d.listingId}/edit`;
    const reason = d.reason ?? 'No reason provided.';
    // In-app inbox: action-required (seller should edit + resubmit)
    // but ALSO dismissible (they may decide to abandon the listing).
    await this.persistByEmail(d.sellerEmail, {
      category: 'SELLER',
      type: 'listing_rejected',
      title: 'Listing needs changes',
      body: `${d.listingTitle} — ${reason}`,
      url: `/listings/${d.listingId}/edit`,
      iconKey: 'sold',
      linkedType: 'listing',
      linkedId: d.listingId,
      dismissible: true,
    });
    const html = this.email({
      status: { tone: 'error', label: 'Not approved' },
      headline: 'Listing not approved',
      body: `Hi ${b(d.sellerName)}, your listing ${b(d.listingTitle)} was not approved. Reason: ${b(reason)}<br><br>You may edit your listing and resubmit for review, or contact support if you believe this is an error.`,
      cta: { label: 'Edit listing', url: editUrl },
      preheader: `${d.listingTitle} was not approved`,
    });
    await this.send(
      d.sellerEmail,
      'Listing not approved: ' + d.listingTitle,
      html,
    );
  }

  // Admin took down a listing AFTER it was already live (different
  // from listingRejected, which fires during initial moderation).
  // The wording emphasises that the listing is gone + invites appeal
  // via support. Reason is mandatory at the service layer so the
  // template can always assume it's there.
  async listingRemovedByAdmin(d: {
    sellerEmail: string;
    sellerName: string;
    listingTitle: string;
    listingId: string;
    reason: string;
  }) {
    const myListingsUrl = `${this.appUrl}/my/listings`;
    const html = this.email({
      status: { tone: 'error', label: 'Removed' },
      headline: 'Listing removed',
      body: `Hi ${b(d.sellerName)}, an admin has removed your listing ${b(d.listingTitle)} from the marketplace. Reason: ${b(d.reason)}<br><br>If you believe this was a mistake, reply to this email or contact ${SUPPORT_EMAIL} and an admin will review the takedown. The listing will not return automatically.`,
      cta: { label: 'Open my listings', url: myListingsUrl },
      preheader: `${d.listingTitle} was removed by an admin`,
    });
    await this.send(d.sellerEmail, 'Listing removed: ' + d.listingTitle, html);
  }

  // Firearm licence expiry — seller-facing. kind 'warn' fires once when a
  // licence enters the 31–90-day window; kind 'delisted' fires when the
  // licence reaches ≤30 days and the daily cron auto-removes the listing.
  async firearmLicenceExpiry(d: {
    sellerEmail: string;
    sellerName: string;
    listingTitle: string;
    listingId: string;
    daysLeft?: number;
  }) {
    const listingUrl = `${this.appUrl}/listings/${d.listingId}`;
    await this.persistByEmail(d.sellerEmail, {
      category: 'SELLER',
      type: 'firearm_licence_expiring',
      title: 'Firearm licence expiring soon',
      body: `${d.listingTitle} — your licence expires in ${d.daysLeft} days. The listing stays live; renew before then so the dealer can complete the transfer.`,
      url: `/listings/${d.listingId}`,
      iconKey: 'sold',
      linkedType: 'listing',
      linkedId: d.listingId,
      dismissible: true,
    });
    const html = this.email({
      status: { tone: 'pending', label: 'Action needed' },
      headline: 'Your firearm licence is expiring',
      body: `Hi ${b(d.sellerName)}, the licence for your listing ${b(d.listingTitle)} expires in ${b(String(d.daysLeft))} days. The listing stays live and the expiry date is shown to buyers. Renew it before then so the dealer can complete the transfer.`,
      cta: { label: 'View listing', url: listingUrl },
      preheader: `${d.listingTitle}: firearm licence expiring soon`,
    });
    await this.send(
      d.sellerEmail,
      'Firearm licence expiring soon: ' + d.listingTitle,
      html,
    );
  }

  // ---------------------------------------------------------------
  // Stale-listing lifecycle (non-firearm listings, which have no licence
  // expiry to delist them). Two kinds:
  //   'nudge'   — 75 days old: "is this still for sale?" one-shot.
  //   'expired' — 90 days old: flipped to EXPIRED, one-tap relist.
  // Dead inventory made buyers waste offers on items sold elsewhere months
  // ago — and under the reject-strike policy the seller then ate a strike
  // for declining. Email + inbox only (no SMS — not time-critical, and
  // SMS-ing every ageing listing would be costly noise).
  // ---------------------------------------------------------------
  async listingStale(d: {
    sellerEmail: string;
    sellerName: string;
    listingTitle: string;
    listingId: string;
    kind: 'nudge' | 'expired';
    daysOld: number;
  }) {
    const myListingsUrl = `${this.appUrl}/my/listings`;
    if (d.kind === 'nudge') {
      await this.persistByEmail(d.sellerEmail, {
        category: 'SELLER',
        type: 'listing_stale_nudge',
        title: 'Still for sale?',
        body: `${d.listingTitle} has been listed ${d.daysOld} days. Tap "Still for sale" to keep it live, or remove it — listings expire at 90 days.`,
        url: '/my/listings',
        iconKey: 'sold',
        linkedType: 'listing',
        linkedId: d.listingId,
        dismissible: true,
      });
      const html = this.email({
        status: { tone: 'pending', label: 'Still available?' },
        headline: 'Is this still for sale?',
        body: `Hi ${b(d.sellerName)}, your listing ${b(d.listingTitle)} has been up for ${b(String(d.daysOld) + ' days')}. If it's still available, tap <b>Still for sale</b> on your listings page and the clock resets. If you've sold it elsewhere, please remove it so buyers don't make offers you'd have to decline. Listings that reach 90 days without being renewed are expired automatically.`,
        cta: { label: 'Confirm it’s still for sale', url: myListingsUrl },
        preheader: `${d.listingTitle}: still for sale?`,
      });
      await this.send(d.sellerEmail, `Still for sale? ${d.listingTitle}`, html);
      return;
    }
    await this.persistByEmail(d.sellerEmail, {
      category: 'SELLER',
      type: 'listing_expired_stale',
      title: 'Listing expired',
      body: `${d.listingTitle} reached ${d.daysOld} days and was expired. Relist it in one tap if it's still available.`,
      url: '/my/listings',
      iconKey: 'sold',
      linkedType: 'listing',
      linkedId: d.listingId,
      dismissible: true,
    });
    const html = this.email({
      status: { tone: 'pending', label: 'Expired' },
      headline: 'Your listing expired',
      body: `Hi ${b(d.sellerName)}, ${b(d.listingTitle)} was listed for ${b(String(d.daysOld) + ' days')} without selling, so it has been expired and removed from search. Nothing is lost — if it's still available, relist it from your listings page and it goes straight back up.`,
      cta: { label: 'Relist it', url: myListingsUrl },
      preheader: `${d.listingTitle} expired — relist in one tap`,
    });
    await this.send(d.sellerEmail, `Listing expired: ${d.listingTitle}`, html);
  }

  // ---------------------------------------------------------------
  // A published listing ended up with ZERO photos (the seller's browser or
  // PWA died mid-upload after moderation had already set it ACTIVE, so the
  // client-side rollback never fired). The sweep moves it back to DRAFT
  // rather than leaving an unsellable blank listing in search; tell the
  // seller how to finish it.
  // ---------------------------------------------------------------
  async listingPhotosMissing(d: {
    sellerEmail: string;
    sellerName: string;
    listingTitle: string;
    listingId: string;
  }) {
    await this.persistByEmail(d.sellerEmail, {
      category: 'SELLER',
      type: 'listing_photos_missing',
      title: 'Your listing needs photos',
      body: `${d.listingTitle} was published without photos and has been moved back to drafts — add photos and publish again.`,
      url: '/my/listings',
      iconKey: 'sold',
      linkedType: 'listing',
      linkedId: d.listingId,
      dismissible: false,
    });
    const html = this.email({
      status: { tone: 'pending', label: 'Action needed' },
      headline: 'Your listing is missing its photos',
      body: `Hi ${b(d.sellerName)}, ${b(d.listingTitle)} was published but none of its photos finished uploading — usually a dropped connection or a closed tab mid-upload. We've moved it back to your drafts so buyers never see a blank listing. Open it, add the photos, and publish again.`,
      cta: { label: 'Finish my listing', url: `${this.appUrl}/my/listings` },
      preheader: `${d.listingTitle} needs photos before it can go live`,
    });
    await this.send(
      d.sellerEmail,
      `Action needed: ${d.listingTitle} is missing photos`,
      html,
    );
  }

  // ---------------------------------------------------------------
  // Offer notifications
  // ---------------------------------------------------------------
  /**
   * Per-item offer pricing for copy. Offers carry a PER-ITEM amount and a
   * quantity (2026-12-09); a multi-unit offer must read as
   * "R80.00 × 2 = R160.00", not "R80.00" (which is what made the original
   * buyer think R80 bought two tags).
   */
  private offerPriceLabel(unit: number, quantity?: number, total?: number): string {
    const qty = Math.max(1, Math.floor(quantity ?? 1));
    const sum = total ?? unit * qty;
    return qty > 1
      ? `${formatRand(unit)} × ${qty} = ${formatRand(sum)}`
      : formatRand(unit);
  }

  private offerPriceSms(unit: number, quantity?: number, total?: number): string {
    const qty = Math.max(1, Math.floor(quantity ?? 1));
    const sum = total ?? unit * qty;
    return qty > 1
      ? `R${Math.round(unit / 100)} x ${qty} (R${Math.round(sum / 100)})`
      : `R${Math.round(unit / 100)}`;
  }

  async offerReceived(d: {
    sellerEmail: string;
    sellerName: string;
    sellerPhone?: string | null;
    buyerName: string;
    listingTitle: string;
    listingId: string;
    offerAmount: number;
    quantity?: number;
    totalAmount?: number;
    offerId: string;
    /** Offer is at/above the seller's auto-accept threshold — louder copy,
     *  force-push, and a heads-up that declining it has consequences. */
    meetsAutoAccept?: boolean;
    /**
     * When set, used as both the email CTA target AND the SMS link.
     * Generated by OffersService from an OFFER_DECISION ActionToken
     * so the seller can accept/reject/counter from the SMS without
     * needing an identity provider sign-in. Falls back to the dashboard URL when
     * absent.
     */
    actionUrl?: string;
  }) {
    const url = d.actionUrl ?? `${this.appUrl}/offers/received`;
    // meetsAutoAccept — the offer is at/above the seller's own auto-accept
    // price. It still needs their confirmation (no instant acceptance),
    // but the copy is louder and the inbox row force-pushes.
    const qualifies = !!d.meetsAutoAccept;
    // In-app inbox row. Action-required (not dismissible) — the seller
    // must accept / reject / counter on /offers/received to clear it.
    // OffersService.{accept,reject,counter}Offer call resolveByEntity
    // for these.
    await this.persistByEmail(d.sellerEmail, {
      category: 'SELLER',
      type: 'offer_received',
      title: qualifies ? 'Offer at your asking price!' : 'New offer received',
      body: qualifies
        ? `${d.buyerName} offered ${this.offerPriceLabel(d.offerAmount, d.quantity, d.totalAmount)} on ${d.listingTitle} — meets your auto-accept price. Confirm to sell.`
        : `${d.buyerName} offered ${this.offerPriceLabel(d.offerAmount, d.quantity, d.totalAmount)} on ${d.listingTitle}`,
      url: d.actionUrl ?? '/offers/received',
      iconKey: 'offer',
      linkedType: 'offer',
      linkedId: d.offerId,
      dismissible: false,
      forcePush: qualifies,
    });
    const html = this.email({
      status: { tone: 'pending', label: qualifies ? 'Offer at your price' : 'New offer' },
      headline: qualifies ? 'Offer meets your asking price' : 'New offer',
      body: qualifies
        ? `Hi ${b(d.sellerName)}, ${b(d.buyerName)} offered ${b(this.offerPriceLabel(d.offerAmount, d.quantity, d.totalAmount))} on ${b(d.listingTitle)} — at or above the auto-accept price you set. Please confirm (accept) or decline it. Note: declining any offer records a strike against your seller standing (except genuine buyer concerns, which go to review). Three strikes suspends selling on your account.`
        : `Hi ${b(d.sellerName)}, ${b(d.buyerName)} has made an offer on your listing ${b(d.listingTitle)}. You can accept, reject, or make a single counter-offer. The offer expires in 48 hours.`,
      rows: [
        { label: 'Item', value: d.listingTitle },
        { label: 'Offer amount', value: this.offerPriceLabel(d.offerAmount, d.quantity, d.totalAmount) },
      ],
      cta: { label: 'Review offer', url },
      preheader: `${d.buyerName} offered ${this.offerPriceLabel(d.offerAmount, d.quantity, d.totalAmount)}`,
    });
    await this.send(
      d.sellerEmail,
      (qualifies ? 'Offer at your price — ' : 'New offer on: ') + d.listingTitle,
      html,
    );
    // SMS — only when we have a token URL (otherwise the SMS would
    // bounce the seller to /sign-in which isn't actionable from a
    // phone with no the identity provider session). The character budget is tight —
    // truncate the title so the URL fits.
    if (d.actionUrl) {
      await this.sendSms(
        d.sellerPhone,
        qualifies
          ? `ALL Outdoor: ${this.offerPriceSms(d.offerAmount, d.quantity, d.totalAmount)} offer on ${truncate(d.listingTitle, 24)} MEETS your asking price. Confirm: ${d.actionUrl}`
          : `ALL Outdoor: ${truncate(d.buyerName, 20)} offered ${this.offerPriceSms(d.offerAmount, d.quantity, d.totalAmount)} on ${truncate(d.listingTitle, 28)}. Accept/decline/counter: ${d.actionUrl}`,
        `offer-${d.offerId}`,
        {
        },
      );
    }
  }

  // ─── Bank-account verification (Peach BANV) ─────────────────────────
  // Fired from the BANV result webhook when a seller's bank account could
  // NOT be verified. Money-critical (their payouts are on hold), so it goes
  // out on every channel: non-dismissible inbox row (force-push), email with
  // a fix-it CTA, and SMS. The row is linked ('bank', userId) and resolves
  // when the user re-saves banking details or a later verification passes.
  async bankVerificationFailed(d: {
    email: string;
    name: string;
    phone?: string | null;
    userId: string;
    /** 'mismatch' = account/ownership didn't match; 'failed' = the check
     *  itself errored (usually wrong account number / branch code). */
    kind: 'mismatch' | 'failed';
  }) {
    const fixUrl = `${this.appUrl}/profile/edit`;
    const summary =
      d.kind === 'mismatch'
        ? 'We couldn’t confirm that this bank account belongs to you.'
        : 'We couldn’t verify your bank account details.';
    const detail =
      d.kind === 'mismatch'
        ? 'The account must be in your own name — the same name and ID number you verified with. A spouse’s, business partner’s or company account won’t pass. Please check the account number, branch code and account type, and make sure the account is open and in your name.'
        : 'The account number or branch code may be mistyped, or the account type may be wrong. Please re-check your details and save them again — verification re-runs automatically.';

    await this.persistByEmail(d.email, {
      category: 'SELLER',
      type: 'bank_verify_failed',
      title: 'Bank account needs attention',
      body: `${summary} Payouts are on hold until your banking details are corrected.`,
      url: '/profile/edit',
      iconKey: 'transaction',
      linkedType: 'bank',
      linkedId: d.userId,
      dismissible: false,
      forcePush: true,
    });
    const html = this.email({
      status: { tone: 'error', label: 'Action needed' },
      headline: 'Your bank account could not be verified',
      body: `Hi ${b(d.name)}, ${summary} Any money owed to you stays safely held — nothing is lost — but payouts are on hold until this is fixed. ${detail}`,
      cta: { label: 'Fix banking details', url: fixUrl },
      preheader: 'Payouts on hold — banking details need attention',
    });
    await this.send(d.email, 'Action needed: bank account could not be verified', html);
    await this.sendSms(
      d.phone,
      `ALL Outdoor: we couldn't verify your bank account — payouts are on hold. Fix your details: ${fixUrl}`,
      `banv-${d.userId}`,
    );
  }

  // Quiet confirmation when verification passes — inbox-only (dismissible),
  // no email/SMS noise for the happy path.
  async bankVerificationPassed(d: { email: string; userId: string }) {
    await this.persistByEmail(d.email, {
      category: 'SELLER',
      type: 'bank_verify_passed',
      title: 'Bank account verified',
      body: 'Your bank account has been verified — payouts can be paid to you.',
      url: '/profile/edit',
      iconKey: 'transaction',
      linkedType: 'bank',
      linkedId: d.userId,
      dismissible: true,
    });
  }

  async offerAccepted(d: {
    buyerEmail: string;
    buyerName: string;
    buyerPhone?: string | null;
    listingTitle: string;
    listingId: string;
    acceptedAmount: number;
    quantity?: number;
    totalAmount?: number;
    offerId: string;
    /**
     * Optional CHECKOUT token URL. When set, the email CTA + SMS
     * link both deep-link the buyer straight into the checkout page
     * without needing to sign in. Falls back to the existing
     * /checkout/offer/[id] URL (which requires the identity provider auth).
     */
    actionUrl?: string;
  }) {
    const url = d.actionUrl ?? `${this.appUrl}/checkout/offer/${d.offerId}`;
    // In-app inbox: buyer must pay, but the Transaction model has no
    // offerId foreign key so we can't auto-resolve from the payment
    // flow. Marked dismissible — the buyer can tap → goes to checkout
    // → pays → returns and dismisses the row themselves.
    await this.persistByEmail(d.buyerEmail, {
      category: 'BUYER',
      type: 'offer_accepted',
      title: 'Offer accepted — pay within 24h',
      body: `${d.listingTitle} — ${this.offerPriceLabel(d.acceptedAmount, d.quantity, d.totalAmount)}`,
      url: d.actionUrl ?? `/checkout/offer/${d.offerId}`,
      iconKey: 'offer',
      linkedType: 'offer',
      linkedId: d.offerId,
      dismissible: true,
    });
    const html = this.email({
      status: { tone: 'success', label: 'Accepted' },
      headline: 'Your offer was accepted',
      body: `Hi ${b(d.buyerName)}, your offer of ${b(this.offerPriceLabel(d.acceptedAmount, d.quantity, d.totalAmount))} on ${b(d.listingTitle)} has been accepted. Complete your checkout within 24 hours to secure the item.`,
      cta: { label: 'Pay now', url },
      preheader: `Your ${this.offerPriceLabel(d.acceptedAmount, d.quantity, d.totalAmount)} offer was accepted`,
    });
    await this.send(d.buyerEmail, 'Offer accepted — ' + d.listingTitle, html);
    if (d.actionUrl) {
      await this.sendSms(
        d.buyerPhone,
        `ALL Outdoor: Your offer ${this.offerPriceSms(d.acceptedAmount, d.quantity, d.totalAmount)} on ${truncate(d.listingTitle, 30)} was accepted. Pay within 24h: ${d.actionUrl}`,
        `offer-acc-${d.offerId}`,
        {
        },
      );
    }
  }

  async offerRejected(d: {
    buyerEmail: string;
    buyerName: string;
    listingTitle: string;
    listingId: string;
    offerId: string;
    /** Human label of the seller's ticklist reason (e.g. "Item is no
     *  longer available"). Absent on auto-declines (lowball filter). */
    reasonLabel?: string;
  }) {
    const url = `${this.appUrl}/listings/${d.listingId}`;
    const reasonSuffix = d.reasonLabel ? ` Reason: ${d.reasonLabel}.` : '';
    // In-app inbox: final state — dismissible (no action to take).
    await this.persistByEmail(d.buyerEmail, {
      category: 'BUYER',
      type: 'offer_rejected',
      title: 'Offer declined',
      body: `Your offer on ${d.listingTitle} was declined.${reasonSuffix}`,
      url: `/listings/${d.listingId}`,
      iconKey: 'offer',
      linkedType: 'offer',
      linkedId: d.offerId,
      dismissible: true,
    });
    const html = this.email({
      status: { tone: 'error', label: 'Declined' },
      headline: 'Offer declined',
      body: `Hi ${b(d.buyerName)}, the seller has declined your offer on ${b(d.listingTitle)}.${reasonSuffix}`,
      cta: { label: 'View listing', url },
      preheader: `Offer declined — ${d.listingTitle}`,
    });
    await this.send(d.buyerEmail, 'Offer declined — ' + d.listingTitle, html);
  }

  async offerCountered(d: {
    buyerEmail: string;
    buyerName: string;
    buyerPhone?: string | null;
    listingTitle: string;
    listingId: string;
    originalAmount: number;
    counterAmount: number;
    quantity?: number;
    originalTotalAmount?: number;
    totalAmount?: number;
    sellerNote?: string;
    offerId: string;
    /**
     * Optional COUNTER_DECISION token URL. When set, the SMS link
     * drops the buyer on /a/<token> where they can accept/reject
     * the counter or counter back, without signing in.
     */
    actionUrl?: string;
  }) {
    const url = d.actionUrl ?? `${this.appUrl}/my/offers`;
    const rows: { label: string; value: string }[] = [
      { label: 'Item', value: d.listingTitle },
      { label: 'Your offer', value: this.offerPriceLabel(d.originalAmount, d.quantity, d.originalTotalAmount) },
      { label: 'Seller counter', value: this.offerPriceLabel(d.counterAmount, d.quantity, d.totalAmount) },
    ];
    if (d.sellerNote) {
      rows.push({ label: 'Seller note', value: d.sellerNote });
    }
    const html = this.email({
      status: { tone: 'pending', label: 'Counter-offer' },
      headline: 'Counter-offer received',
      body: `Hi ${b(d.buyerName)}, the seller has countered your offer on ${b(d.listingTitle)}. You can accept or reject the counter. This is the final offer and it expires in 24 hours.`,
      rows,
      cta: { label: 'Accept or decline', url },
      preheader: `Seller countered at ${this.offerPriceLabel(d.counterAmount, d.quantity, d.totalAmount)}`,
    });
    await this.send(d.buyerEmail, 'Counter-offer on: ' + d.listingTitle, html);
    // In-app inbox: buyer must respond to the counter → action-required.
    // Cleared when buyer accepts / rejects / counter-counters via
    // OffersService — same resolveByEntity('offer', offerId) call site
    // resolves both the seller's offer_received AND the buyer's
    // offer_countered notifications on the same offer.
    await this.persistByEmail(d.buyerEmail, {
      category: 'BUYER',
      type: 'offer_countered',
      title: 'Seller countered your offer',
      body: `${d.listingTitle} — ${this.offerPriceLabel(d.originalAmount, d.quantity, d.originalTotalAmount)} → ${this.offerPriceLabel(d.counterAmount, d.quantity, d.totalAmount)}`,
      url: d.actionUrl ?? '/my/offers',
      iconKey: 'offer',
      linkedType: 'offer',
      linkedId: d.offerId,
      dismissible: false,
    });
    if (d.actionUrl) {
      await this.sendSms(
        d.buyerPhone,
        `ALL Outdoor: Seller countered at ${this.offerPriceSms(d.counterAmount, d.quantity, d.totalAmount)} on ${truncate(d.listingTitle, 28)}. Accept/decline within 24h: ${d.actionUrl}`,
        `counter-${d.offerId}`,
        {
        },
      );
    }
  }

  async counterAccepted(d: {
    sellerEmail: string;
    sellerName: string;
    buyerName: string;
    listingTitle: string;
    listingId: string;
    counterAmount: number;
    quantity?: number;
    totalAmount?: number;
    offerId: string;
  }) {
    // In-app inbox: informational — seller just needs to know the
    // buyer's accepted the counter. Buyer has 24h to pay. Dismissible
    // because the next action belongs to the buyer.
    await this.persistByEmail(d.sellerEmail, {
      category: 'SELLER',
      type: 'counter_accepted',
      title: 'Counter accepted',
      body: `${d.buyerName} accepted your ${this.offerPriceLabel(d.counterAmount, d.quantity, d.totalAmount)} counter on ${d.listingTitle}.`,
      url: `/offers/received`,
      iconKey: 'offer',
      linkedType: 'offer',
      linkedId: d.offerId,
      dismissible: true,
    });
    const html = this.email({
      status: { tone: 'success', label: 'Counter accepted' },
      headline: 'Counter accepted',
      body: `Hi ${b(d.sellerName)}, ${b(d.buyerName)} has accepted your counter-offer of ${b(this.offerPriceLabel(d.counterAmount, d.quantity, d.totalAmount))} on ${b(d.listingTitle)}. They will complete checkout within 24 hours.`,
      cta: {
        label: 'View received offers',
        url: `${this.appUrl}/offers/received`,
      },
      preheader: `${d.buyerName} accepted your counter`,
    });
    await this.send(
      d.sellerEmail,
      'Counter accepted — ' + d.listingTitle,
      html,
    );
  }

  async counterRejected(d: {
    sellerEmail: string;
    sellerName: string;
    buyerName: string;
    listingTitle: string;
    listingId: string;
    offerId: string;
  }) {
    // In-app inbox: informational, final state. Dismissible.
    await this.persistByEmail(d.sellerEmail, {
      category: 'SELLER',
      type: 'counter_rejected',
      title: 'Counter declined',
      body: `${d.buyerName} declined your counter on ${d.listingTitle}. Listing stays active.`,
      url: `/listings/${d.listingId}`,
      iconKey: 'offer',
      linkedType: 'offer',
      linkedId: d.offerId,
      dismissible: true,
    });
    const html = this.email({
      status: { tone: 'error', label: 'Counter declined' },
      headline: 'Counter declined',
      body: `Hi ${b(d.sellerName)}, ${b(d.buyerName)} has declined your counter-offer on ${b(d.listingTitle)}. The listing remains active.`,
      cta: {
        label: 'View listing',
        url: `${this.appUrl}/listings/${d.listingId}`,
      },
      preheader: `${d.buyerName} declined your counter`,
    });
    await this.send(
      d.sellerEmail,
      'Counter declined — ' + d.listingTitle,
      html,
    );
  }

  // Seller notice — their auto-accept threshold just sold the item.
  // (Buyer gets the standard offerAccepted pay-now flow separately.)
  async offerAutoAccepted(d: {
    sellerEmail: string;
    sellerName: string;
    sellerPhone?: string | null;
    buyerName: string;
    listingTitle: string;
    listingId: string;
    amount: number;
    offerId: string;
  }) {
    await this.persistByEmail(d.sellerEmail, {
      category: 'SELLER',
      type: 'offer_auto_accepted',
      title: 'Sold at your auto-accept price',
      body: `${d.buyerName} offered ${formatRand(d.amount)} on ${d.listingTitle} — auto-accepted. They have 24h to pay.`,
      url: `/listings/${d.listingId}`,
      iconKey: 'offer',
      linkedType: 'offer',
      linkedId: d.offerId,
      dismissible: true,
    });
    const html = this.email({
      status: { tone: 'success', label: 'Auto-accepted' },
      headline: 'Sold at your auto-accept price',
      body: `Hi ${b(d.sellerName)}, ${b(d.buyerName)} offered ${b(formatRand(d.amount))} on ${b(d.listingTitle)} — at or above your auto-accept threshold, so it was accepted instantly. The buyer has 24 hours to pay; we'll let you know the moment payment lands.`,
      cta: {
        label: 'View listing',
        url: `${this.appUrl}/listings/${d.listingId}`,
      },
      preheader: `Auto-accepted at ${formatRand(d.amount)} — ${d.listingTitle}`,
    });
    await this.send(d.sellerEmail, 'Sold at your auto-accept price — ' + d.listingTitle, html);
    await this.sendSms(
      d.sellerPhone,
      `ALL Outdoor: ${truncate(d.listingTitle, 30)} auto-accepted at R${Math.round(d.amount / 100)}. Buyer has 24h to pay.`,
      `offer-auto-acc-${d.offerId}`,
    );
  }

  // Seller notice — the buyer withdrew their pending offer.
  async offerWithdrawn(d: {
    sellerEmail: string;
    sellerName: string;
    buyerName: string;
    listingTitle: string;
    listingId: string;
    offerId: string;
  }) {
    await this.persistByEmail(d.sellerEmail, {
      category: 'SELLER',
      type: 'offer_withdrawn',
      title: 'Offer withdrawn',
      body: `${d.buyerName} withdrew their offer on ${d.listingTitle}. Listing stays active.`,
      url: `/listings/${d.listingId}`,
      iconKey: 'offer',
      linkedType: 'offer',
      linkedId: d.offerId,
      dismissible: true,
    });
    const html = this.email({
      status: { tone: 'error', label: 'Withdrawn' },
      headline: 'Offer withdrawn',
      body: `Hi ${b(d.sellerName)}, ${b(d.buyerName)} has withdrawn their offer on ${b(d.listingTitle)}. The listing remains active.`,
      cta: {
        label: 'View listing',
        url: `${this.appUrl}/listings/${d.listingId}`,
      },
      preheader: `${d.buyerName} withdrew their offer`,
    });
    await this.send(d.sellerEmail, 'Offer withdrawn — ' + d.listingTitle, html);
  }

  // Buyer notice — their offer lapsed with no seller response (48h).
  async offerExpiredBuyer(d: {
    buyerEmail: string;
    buyerName: string;
    listingTitle: string;
    listingId: string;
    offerId: string;
  }) {
    await this.persistByEmail(d.buyerEmail, {
      category: 'BUYER',
      type: 'offer_expired',
      title: 'Offer expired',
      body: `The seller didn't respond to your offer on ${d.listingTitle} in time. You can make a new offer while the listing is live.`,
      url: `/listings/${d.listingId}`,
      iconKey: 'offer',
      linkedType: 'offer',
      linkedId: d.offerId,
      dismissible: true,
    });
    const html = this.email({
      status: { tone: 'error', label: 'Expired' },
      headline: 'Your offer expired',
      body: `Hi ${b(d.buyerName)}, the seller didn't respond to your offer on ${b(d.listingTitle)} within 48 hours, so it has expired. The listing is still live — you're welcome to make a new offer.`,
      cta: {
        label: 'View listing',
        url: `${this.appUrl}/listings/${d.listingId}`,
      },
      preheader: `Your offer on ${d.listingTitle} expired`,
    });
    await this.send(d.buyerEmail, 'Your offer expired — ' + d.listingTitle, html);
  }

  // Seller notice — their counter lapsed unanswered (24h).
  async counterExpiredSeller(d: {
    sellerEmail: string;
    sellerName: string;
    buyerName: string;
    listingTitle: string;
    listingId: string;
    offerId: string;
  }) {
    await this.persistByEmail(d.sellerEmail, {
      category: 'SELLER',
      type: 'counter_expired',
      title: 'Counter expired',
      body: `${d.buyerName} didn't respond to your counter on ${d.listingTitle} in time. Listing stays active.`,
      url: `/listings/${d.listingId}`,
      iconKey: 'offer',
      linkedType: 'offer',
      linkedId: d.offerId,
      dismissible: true,
    });
    const html = this.email({
      status: { tone: 'error', label: 'Expired' },
      headline: 'Your counter-offer expired',
      body: `Hi ${b(d.sellerName)}, ${b(d.buyerName)} didn't respond to your counter-offer on ${b(d.listingTitle)} within 24 hours, so it has expired. The listing remains active.`,
      cta: {
        label: 'View listing',
        url: `${this.appUrl}/listings/${d.listingId}`,
      },
      preheader: `Your counter on ${d.listingTitle} expired`,
    });
    await this.send(d.sellerEmail, 'Counter expired — ' + d.listingTitle, html);
  }

  // Both-party notice — an ACCEPTED offer's 24h pay window lapsed.
  // Seller learns their sale evaporated; buyer learns the sale was
  // cancelled (and takes a non-payment strike, handled by OffersService).
  async acceptedOfferLapsed(d: {
    sellerEmail: string;
    sellerName: string;
    sellerPhone?: string | null;
    buyerEmail: string;
    buyerName: string;
    buyerPhone?: string | null;
    listingTitle: string;
    listingId: string;
    amount: number;
    quantity?: number;
    totalAmount?: number;
    offerId: string;
  }) {
    // Seller side
    await this.persistByEmail(d.sellerEmail, {
      category: 'SELLER',
      type: 'offer_payment_lapsed',
      title: 'Buyer never paid',
      body: `The accepted ${this.offerPriceLabel(d.amount, d.quantity, d.totalAmount)} offer on ${d.listingTitle} wasn't paid within 24h. The listing is active again — other buyers can offer.`,
      url: `/listings/${d.listingId}`,
      iconKey: 'offer',
      linkedType: 'offer',
      linkedId: d.offerId,
      dismissible: true,
    });
    const sellerHtml = this.email({
      status: { tone: 'error', label: 'Payment lapsed' },
      headline: 'The buyer never paid',
      body: `Hi ${b(d.sellerName)}, the accepted offer of ${b(this.offerPriceLabel(d.amount, d.quantity, d.totalAmount))} on ${b(d.listingTitle)} was not paid within the 24-hour window, so the sale has been cancelled. Your listing is active again and open to new offers.`,
      cta: {
        label: 'View listing',
        url: `${this.appUrl}/listings/${d.listingId}`,
      },
      preheader: `Accepted offer on ${d.listingTitle} — buyer never paid`,
    });
    await this.send(d.sellerEmail, 'Buyer never paid — ' + d.listingTitle, sellerHtml);
    await this.sendSms(
      d.sellerPhone,
      `ALL Outdoor: The accepted offer on ${truncate(d.listingTitle, 30)} wasn't paid in 24h. Your listing is active again.`,
      `offer-lapse-s-${d.offerId}`,
    );
    // Buyer side
    await this.persistByEmail(d.buyerEmail, {
      category: 'BUYER',
      type: 'offer_payment_lapsed',
      title: 'Payment window missed — sale cancelled',
      body: `You didn't complete payment for ${d.listingTitle} within 24h, so the sale was cancelled.`,
      url: `/listings/${d.listingId}`,
      iconKey: 'offer',
      linkedType: 'offer',
      linkedId: d.offerId,
      dismissible: true,
    });
    const buyerHtml = this.email({
      status: { tone: 'error', label: 'Sale cancelled' },
      headline: 'Payment window missed',
      body: `Hi ${b(d.buyerName)}, your accepted offer of ${b(this.offerPriceLabel(d.amount, d.quantity, d.totalAmount))} on ${b(d.listingTitle)} was cancelled because payment wasn't completed within 24 hours. Repeated unpaid commitments lead to a bidding and offer suspension.`,
      cta: {
        label: 'View listing',
        url: `${this.appUrl}/listings/${d.listingId}`,
      },
      preheader: `Sale cancelled — payment window missed`,
    });
    await this.send(d.buyerEmail, 'Sale cancelled — payment window missed', buyerHtml);
  }

  // ---------------------------------------------------------------
  // Auction notifications
  // ---------------------------------------------------------------

  async bidPlaced(
    sellerEmail: string,
    listingTitle: string,
    amount: number,
    sellerPhone?: string | null,
    listingId?: string,
  ) {
    const url = `${this.appUrl}`;
    const html = this.email({
      status: { tone: 'pending', label: 'New bid' },
      headline: 'New bid on your auction',
      body: `A new bid of ${b(formatRand(amount))} has been placed on ${b(listingTitle)}. You will receive another email when the auction ends.`,
      cta: { label: 'View listing', url },
      preheader: `${formatRand(amount)} bid on ${listingTitle}`,
    });
    await this.send(sellerEmail, 'New bid: ' + listingTitle, html);
    if (sellerPhone) {
      await this.sendSms(
        sellerPhone,
        `ALL Outdoor: New bid R${(amount / 100).toFixed(0)} on ${truncate(listingTitle, 40)}.`,
        `bid-${listingId ?? 'x'}-${amount}`,
      );
    }
  }

  async bidOutbid(
    buyerEmail: string,
    listingTitle: string,
    newAmount: number,
    buyerPhone?: string | null,
    listingId?: string,
    /**
     * AUCTION_BID token URL. When provided, drops the outbid buyer
     * on /a/<token> where they can pick "raise auto-bid" or "single
     * bid" without signing in. Falls back to the listing URL when
     * absent (still functional, just one extra tap to sign in).
     */
    actionUrl?: string,
  ) {
    const url =
      actionUrl ??
      (listingId ? `${this.appUrl}/listings/${listingId}` : this.appUrl);
    // In-app inbox: action-required. Buyer must place a higher bid (or
    // accept the loss when auction closes). Linked on listingId so when
    // the same user bids again on this auction, their previous outbid
    // notifications auto-resolve via BidsService.placeBid →
    // resolveByEntity('listing', listingId, bidderId). When the auction
    // closes, the cron resolves remaining outbid rows as 'auto_expired'.
    await this.persistByEmail(buyerEmail, {
      category: 'BUYER',
      type: 'bid_outbid',
      title: "You've been outbid",
      body: `${listingTitle} — current bid ${formatRand(newAmount)}`,
      url: actionUrl ?? (listingId ? `/listings/${listingId}` : '/'),
      iconKey: 'bid',
      linkedType: 'listing',
      linkedId: listingId,
      dismissible: false,
    });
    const html = this.email({
      status: { tone: 'error', label: 'Outbid' },
      headline: "You've been outbid",
      body: `Another bidder has overtaken you on ${b(listingTitle)}. The current high bid is now ${b(formatRand(newAmount))}. You can raise your maximum bid to take the lead — the system will only bid up to that amount on your behalf.`,
      cta: { label: 'Bid again', url },
      preheader: `Outbid — high bid is now ${formatRand(newAmount)}`,
    });
    await this.send(buyerEmail, 'Outbid on: ' + listingTitle, html);
    if (buyerPhone) {
      const smsBody = actionUrl
        ? `ALL Outdoor: Outbid on ${truncate(listingTitle, 26)} — high R${(newAmount / 100).toFixed(0)}. Bid again: ${actionUrl}`
        : `ALL Outdoor: Outbid on ${truncate(listingTitle, 30)} — current bid R${(newAmount / 100).toFixed(0)}.`;
      await this.sendSms(
        buyerPhone,
        smsBody,
        `outbid-${listingId ?? 'x'}-${newAmount}`,
        {
        },
      );
    }
  }

  // M30 — one-shot 'auction ended, you did not win' notice for a losing
  // bidder. Dismissible (final state, no action). Linked on the listing so
  // it can auto-resolve if ever needed. No SMS spam beyond the single row +
  // email — losers already got per-bid outbid SMS during the auction.
  //
  // ⚠️ Links to /listings/<id>/result, NOT the PDP: an EXPIRED listing 404s
  // for non-owners (dead inventory must not stay crawlable), so the PDP link
  // dropped every losing bidder on the generic 404 instead of the outcome
  // (2026-11 audit M3). The result page reads the public auction-state
  // endpoint, which still serves the final state.
  async auctionEndedLoser(
    loserEmail: string,
    listingTitle: string,
    finalBid: number,
    listingId: string,
  ) {
    await this.persistByEmail(loserEmail, {
      category: 'BUYER',
      type: 'auction_lost',
      title: 'Auction ended — you didn’t win',
      body: `${listingTitle} closed at ${formatRand(finalBid)}.`,
      url: `/listings/${listingId}/result`,
      iconKey: 'bid',
      linkedType: 'listing',
      linkedId: listingId,
      dismissible: true,
    });
    const html = this.email({
      status: { tone: 'error', label: 'Auction ended' },
      headline: 'Auction ended',
      body: `Bidding has closed on ${b(listingTitle)} at ${b(formatRand(finalBid))}. You weren’t the winning bidder this time — browse similar listings to keep hunting.`,
      cta: {
        label: 'See the result',
        url: `${this.appUrl}/listings/${listingId}/result`,
      },
      preheader: `Auction ended — you didn’t win ${listingTitle}`,
    });
    await this.send(loserEmail, 'Auction ended — ' + listingTitle, html);
  }

  // A seller (or the platform) cancelled a live auction. Bidders are told
  // explicitly — the old code left them with an open "you were outbid" row
  // and a listing that silently 404s (2026-11 audit H4/M12).
  async auctionCancelledForBidder(
    bidderEmail: string,
    listingTitle: string,
    listingId: string,
  ) {
    await this.persistByEmail(bidderEmail, {
      category: 'BUYER',
      type: 'auction_cancelled',
      title: 'Auction cancelled',
      body: `${listingTitle} was cancelled before it closed. No sale was made.`,
      url: `/listings/${listingId}/result`,
      iconKey: 'bid',
      linkedType: 'listing',
      linkedId: listingId,
      dismissible: true,
    });
    const html = this.email({
      status: { tone: 'pending', label: 'Auction cancelled' },
      headline: 'Auction cancelled',
      body: `The auction for ${b(listingTitle)} was cancelled before it closed, so no sale was made and no payment is due. You can browse live auctions from your dashboard.`,
      cta: {
        label: 'See the auction',
        url: `${this.appUrl}/listings/${listingId}/result`,
      },
      preheader: `Auction cancelled — ${listingTitle}`,
    });
    await this.send(bidderEmail, 'Auction cancelled — ' + listingTitle, html);
  }

  // The winner of a cancelled sale (seller withdrew the item before it closed,
  // or the platform removed the listing). Tells them plainly nothing is owed.
  async auctionCancelledForWinner(
    winnerEmail: string,
    listingTitle: string,
    listingId: string,
    winnerPhone?: string | null,
  ) {
    await this.persistByEmail(winnerEmail, {
      category: 'BUYER',
      type: 'auction_cancelled',
      title: 'Sale cancelled',
      body: `${listingTitle} was cancelled — you don't have to pay.`,
      url: `/listings/${listingId}/result`,
      iconKey: 'bid',
      linkedType: 'listing',
      linkedId: listingId,
      dismissible: true,
    });
    const html = this.email({
      status: { tone: 'pending', label: 'Sale cancelled' },
      headline: 'Sale cancelled',
      body: `The sale of ${b(listingTitle)} was cancelled, so there is nothing to pay. If you were already charged, reply to this email and we will refund you in full.`,
      cta: {
        label: 'See the auction',
        url: `${this.appUrl}/listings/${listingId}/result`,
      },
      preheader: `Sale cancelled — ${listingTitle}`,
    });
    await this.send(winnerEmail, 'Sale cancelled — ' + listingTitle, html);
    if (winnerPhone) {
      await this.sendSms(
        winnerPhone,
        `ALL Outdoor: The sale of ${truncate(listingTitle, 24)} was cancelled — nothing to pay.`,
        `auction-cancelled-winner-${listingId}`,
      );
    }
  }

  // M31 — one-shot notice to a winner whose 24h pay window lapsed and whose
  // sale was cancelled. Dismissible final state. Sent from AuctionsService's
  // unpaid-winner terminals after their auction_won inbox row is resolved.
  async auctionWinnerLapsed(
    winnerEmail: string,
    listingTitle: string,
    finalBid: number,
    winnerPhone: string | null | undefined,
    listingId: string,
  ) {
    await this.persistByEmail(winnerEmail, {
      category: 'BUYER',
      type: 'auction_win_lapsed',
      title: 'Payment window missed',
      body: `Your win on ${listingTitle} was cancelled — the 24h payment window passed.`,
      url: `/listings/${listingId}/result`,
      iconKey: 'bid',
      linkedType: 'listing',
      linkedId: listingId,
      dismissible: true,
    });
    const html = this.email({
      status: { tone: 'error', label: 'Payment window missed' },
      headline: 'Your auction win was cancelled',
      body: `The 24-hour payment window for ${b(listingTitle)} (${b(formatRand(finalBid))}) has passed, so this sale has been cancelled. Repeated missed payments can lead to your bidding being suspended.`,
      cta: {
        label: 'See the auction',
        url: `${this.appUrl}/listings/${listingId}/result`,
      },
      preheader: `Payment window missed — ${listingTitle}`,
    });
    await this.send(winnerEmail, 'Payment window missed — ' + listingTitle, html);
    if (winnerPhone) {
      await this.sendSms(
        winnerPhone,
        `ALL Outdoor: Your win on ${truncate(listingTitle, 26)} was cancelled — the 24h payment window passed.`,
        `auction-lapsed-${listingId}`,
      );
    }
  }

  async auctionWon(
    winnerEmail: string,
    listingTitle: string,
    amount: number,
    winnerPhone?: string | null,
    listingId?: string,
    /**
     * CHECKOUT token URL. Buyer taps and lands directly on the
     * checkout page for this auction — no sign-in friction. Falls
     * back to /my/bids (the existing dashboard URL, sign-in
     * required) when absent.
     */
    actionUrl?: string,
  ) {
    const url = actionUrl ?? `${this.appUrl}/my/bids`;
    // In-app inbox: action-required (must pay within 24h). Linked on
    // the listingId since the auction won doesn't yet have a tx id
    // until the buyer pays — TransactionsService.payAuction will fire
    // resolveByEntity('listing', listingId, winnerId) at pay-time.
    await this.persistByEmail(winnerEmail, {
      category: 'BUYER',
      type: 'auction_won',
      title: 'You won — pay within 24h',
      body: `${listingTitle} for ${formatRand(amount)}`,
      url: actionUrl ?? (listingId ? `/checkout/${listingId}` : '/my/bids'),
      iconKey: 'trophy',
      linkedType: 'listing',
      linkedId: listingId,
      dismissible: false,
    });
    const html = this.email({
      status: { tone: 'success', label: 'Auction won' },
      headline: 'You won.',
      body: `Congratulations — you won ${b(listingTitle)} with a high bid of ${b(formatRand(amount))}. You have 24 hours to complete checkout. After that, the auction may be offered to the next highest bidder and a strike may be applied to your account.`,
      cta: { label: 'Pay now', url },
      preheader: `You won ${listingTitle} for ${formatRand(amount)}`,
    });
    await this.send(winnerEmail, 'You won — ' + listingTitle, html);
    if (winnerPhone) {
      await this.sendSms(
        winnerPhone,
        `ALL Outdoor: You WON ${truncate(listingTitle, 26)} for R${(amount / 100).toFixed(0)}. Pay within 24h: ${url}`,
        `auction-won-${listingId ?? 'x'}`,
        {
        },
      );
    }
  }

  // The three auction-ended outcomes route to three different
  // templates so the seller's email matches the outcome exactly
  // (sold / reserve not met / no bids). NO_RESERVE and NO_BIDS
  // each have a dedicated template; WON falls back to the inline
  // layout (no dedicated seller-side won template — sale-confirmed
  // is the buyer-side one).
  async auctionEndedForSeller(
    sellerEmail: string,
    listingTitle: string,
    outcome: 'WON' | 'NO_RESERVE' | 'NO_BIDS' | 'WINNER_UNPAID',
    amount: number,
    // Optional listingId so we can deep-link the inbox row to the
    // listing and resolveByEntity('listing', listingId) when the next
    // step lands (e.g. seller relists / buyer pays). Callers that
    // don't have it yet can still call this method — the row just
    // won't auto-resolve.
    listingId?: string,
    // Seller phone — every auction-lifecycle event SMSes (per-bid,
    // won, dispatch all do); the seller-side end notice was the only
    // one that didn't. Optional so existing callers still compile.
    sellerPhone?: string | null,
  ) {
    const ctaUrl = `${this.appUrl}/dashboard`;
    // In-app inbox: WON is action-required (seller needs to track the
    // buyer's payment), NO_RESERVE/NO_BIDS are dismissible final
    // states.
    await this.persistByEmail(sellerEmail, {
      category: 'SELLER',
      type: `auction_ended_${outcome.toLowerCase()}`,
      title:
        outcome === 'WON'
          ? 'Auction sold'
          : outcome === 'NO_RESERVE'
            ? 'Reserve not met'
            : outcome === 'WINNER_UNPAID'
              ? 'Winner didn’t pay'
              : 'Auction ended — no bids',
      body:
        outcome === 'WON'
          ? `${listingTitle} sold for ${formatRand(amount)}. Buyer has 24h to pay.`
          : outcome === 'NO_RESERVE'
            ? `Highest bid ${formatRand(amount)} on ${listingTitle} didn't meet your reserve.`
            : outcome === 'WINNER_UNPAID'
              ? `The winning bidder didn't pay for ${listingTitle} within 24 hours. You can relist it.`
              : `${listingTitle} ended with no bids. Relist to try again.`,
      url: listingId ? `/listings/${listingId}` : '/dashboard',
      iconKey: 'sold',
      linkedType: listingId ? 'listing' : undefined,
      linkedId: listingId,
      dismissible: outcome !== 'WON',
    });
    let html: string;
    let subject: string;
    switch (outcome) {
      case 'WON':
        subject = 'Auction sold — ' + listingTitle;
        html = this.email({
          status: { tone: 'success', label: 'Auction sold' },
          headline: 'Auction sold',
          body: `Your auction ${b(listingTitle)} sold for ${b(formatRand(amount))}. The buyer has 24 hours to complete payment.`,
          cta: { label: 'View dashboard', url: ctaUrl },
          preheader: `Sold for ${formatRand(amount)}`,
        });
        break;
      case 'NO_RESERVE':
        subject = 'Reserve not met — ' + listingTitle;
        html = this.email({
          status: { tone: 'pending', label: 'Reserve not met' },
          headline: 'Reserve not met',
          // FLOW-F5 (M29) — finalizeAuction's NO_RESERVE case just expires the
          // listing; there is no accept-high-bid or counter action, only
          // relist. The old copy promised all three.
          body: `Bidding closed on ${b(listingTitle)} at ${b(formatRand(amount))}, which did not meet your reserve. You can relist it — at the same reserve or a lower one — from your dashboard.`,
          cta: { label: 'View dashboard', url: ctaUrl },
          preheader: `Highest bid ${formatRand(amount)} — below reserve`,
        });
        break;
      case 'NO_BIDS':
        subject = 'No bids — ' + listingTitle;
        html = this.email({
          status: { tone: 'error', label: 'No bids' },
          headline: 'No bids — relist?',
          body: `${b(listingTitle)} ended with no bids. You can relist with a lower reserve.`,
          cta: { label: 'View dashboard', url: ctaUrl },
          preheader: `${listingTitle} closed with no bids`,
        });
        break;
      case 'WINNER_UNPAID':
        subject = 'Winner didn’t pay — ' + listingTitle;
        html = this.email({
          status: { tone: 'error', label: 'Winner didn’t pay' },
          headline: 'The winning bidder didn’t pay',
          body: `The winner of ${b(listingTitle)} (winning bid ${b(formatRand(amount))}) did not complete payment within 24 hours, so the sale was cancelled. You can relist the item from your dashboard.`,
          cta: { label: 'View dashboard', url: ctaUrl },
          preheader: `Winning bidder missed the 24h payment window`,
        });
        break;
    }
    await this.send(sellerEmail, subject, html);
    if (sellerPhone) {
      const smsBody =
        outcome === 'WON'
          ? `ALL Outdoor: Your auction ${truncate(listingTitle, 24)} SOLD for R${(amount / 100).toFixed(0)}. Buyer has 24h to pay.`
          : outcome === 'WINNER_UNPAID'
            ? `ALL Outdoor: The winner of ${truncate(listingTitle, 22)} didn't pay in time. You can relist it: ${ctaUrl}`
            : outcome === 'NO_RESERVE'
              ? `ALL Outdoor: ${truncate(listingTitle, 22)} closed at R${(amount / 100).toFixed(0)} — below your reserve. Relist: ${ctaUrl}`
              : `ALL Outdoor: ${truncate(listingTitle, 24)} ended with no bids. Relist: ${ctaUrl}`;
      await this.sendSms(sellerPhone, smsBody, `auction-ended-${outcome.toLowerCase()}-${listingId ?? 'x'}`);
    }
  }

  // ---------------------------------------------------------------
  // Shipping status notifications (called by webhook handlers)
  // ---------------------------------------------------------------

  async shippingDispatched(
    buyerEmail: string,
    buyerName: string,
    listingTitle: string,
    transactionId: string,
  ) {
    // In-app inbox: action-required (buyer should confirm delivery to
    // release payout; a courier order still unconfirmed 48h after delivery
    // auto-releases instead). Cleared when TransactionsService.confirmDelivery
    // or the 48h auto-release fires resolveByEntity('transaction', txId,
    // buyerUserId).
    await this.persistByEmail(buyerEmail, {
      category: 'BUYER',
      type: 'shipping_dispatched',
      title: 'Dispatched',
      body: `${listingTitle} is on its way.`,
      url: `/transactions/${transactionId}`,
      iconKey: 'dispatch',
      linkedType: 'transaction',
      linkedId: transactionId,
      dismissible: false,
    });
    // In-app + push only — Bob Go handles the buyer's shipping messages.
  }

  /**
   * STORE_PICKUP only — the parcel has reached the Pargo counter. Tells the
   * buyer to collect it, over the SMS rail.
   */
  async shippingReadyForPickup(
    buyerEmail: string,
    buyerName: string,
    listingTitle: string,
    transactionId: string,
    buyerPhone?: string | null,
  ) {
    const url = `${this.appUrl}/transactions/${transactionId}`;
    await this.persistByEmail(buyerEmail, {
      category: 'BUYER',
      type: 'shipping_ready_for_pickup',
      title: 'Ready to collect',
      body: `${listingTitle} is ready to collect at your chosen pickup point. Please collect it as soon as you can.`,
      url: `/transactions/${transactionId}`,
      iconKey: 'transaction',
      linkedType: 'transaction',
      linkedId: transactionId,
      dismissible: false,
    });
    // In-app + push only — Bob Go handles the buyer's shipping messages.
  }

  async shippingDelivered(
    buyerEmail: string,
    buyerName: string,
    listingTitle: string,
    transactionId: string,
    buyerPhone?: string | null,
  ) {
    const url = `${this.appUrl}/transactions/${transactionId}`;
    // In-app inbox: action-required — the buyer should confirm receipt (or
    // report non-delivery) before the seller's payout releases. A courier
    // order still HELD and undisputed 48h after delivery auto-releases
    // (TransactionsService.autoReleaseDeliveredCourierOrders). Cleared by
    // resolveByEntity('transaction', txId, buyerUserId) on confirm or on the
    // automatic release.
    await this.persistByEmail(buyerEmail, {
      category: 'BUYER',
      type: 'shipping_delivered',
      title: 'Delivered — confirm receipt',
      body: `${listingTitle} was delivered. Please confirm receipt. If it never arrived, raise a dispute. If you don't confirm or raise a dispute within 48 hours of delivery, payment is released automatically.`,
      url: `/transactions/${transactionId}`,
      iconKey: 'transaction',
      linkedType: 'transaction',
      linkedId: transactionId,
      dismissible: false,
    });
    // In-app + push only. Bob Go sends the delivered message itself; the row
    // above is resolved when the buyer confirms or the 48h window
    // auto-releases.
  }

  async shippingFailed(
    buyerEmail: string,
    buyerName: string,
    listingTitle: string,
    transactionId: string,
  ) {
    // Email alone was a dead end: no bell row, no push, no SMS. Bob Go owns
    // the carrier conversation but the ORDER still needs a visible state, so
    // the buyer gets an inbox row they can clear once support has resolved it.
    await this.persistByEmail(buyerEmail, {
      category: 'BUYER',
      type: 'shipment_failed',
      title: 'Delivery failed',
      body: `${listingTitle} could not be delivered. The courier may retry — open the order if you need to update your address or contact support.`,
      url: `/transactions/${transactionId}`,
      iconKey: 'transaction',
      linkedType: 'transaction',
      linkedId: transactionId,
      dismissible: true,
      forcePush: true,
    });
    // In-app + push only — Bob Go sends the buyer the delivery-failure notice.
  }

  // ---------------------------------------------------------------
  // Admin: generic credit-low alert (any monitored service).
  // ---------------------------------------------------------------
  // Driven by the /admin/credits monitoring system (CreditThreshold
  // table). The 15-min poll cron calls this when an external service
  // (SMSPortal / Didit / Cloudinary / Gemini / Bob Go) crosses
  // the operator-configured warn or alarm line.
  //
  // severity:
  //   - 'warn'  — email only (amber). One per service per 6h.
  //   - 'alarm' — email + SMS (red).   One per service per 6h.
  //
  // SMS is sent via the caller (it already has the operator's phone
  // from the AdminUser join); this method only renders the email and
  // returns the SMS body string for the caller to feed into sendSms.
  // That way we don't re-fetch admin contact rows here.
  async creditAlert(d: {
    adminEmail: string;
    adminName: string;
    service: string;
    balance: number;
    unit: string;
    severity: 'warn' | 'alarm';
    threshold: number;
  }): Promise<string> {
    const url = `${this.appUrl}/admin/credits`;
    const isAlarm = d.severity === 'alarm';
    const friendlyService = prettyServiceName(d.service);
    const dot = isAlarm ? '🔴' : '🟡';
    const headline = isAlarm
      ? `${friendlyService} credits CRITICAL`
      : `${friendlyService} credits low`;

    const html = this.email({
      status: {
        tone: isAlarm ? 'error' : 'pending',
        label: isAlarm ? 'Critical' : 'Action needed',
      },
      headline,
      body: `Hi ${b(d.adminName)}, the ${b(friendlyService)} service is at ${b(`${d.balance} ${d.unit}`)} — ${isAlarm ? 'BELOW the alarm threshold' : 'below the warn threshold'} of ${b(`${d.threshold} ${d.unit}`)}. Top up before live testing or production traffic hits this service.`,
      rows: [
        { label: 'Service', value: friendlyService },
        { label: 'Current balance', value: `${d.balance} ${d.unit}` },
        { label: 'Threshold', value: `${d.threshold} ${d.unit}` },
        { label: 'Severity', value: isAlarm ? 'ALARM' : 'WARN' },
      ],
      cta: { label: 'Open credits dashboard', url },
      preheader: `${friendlyService} at ${d.balance} ${d.unit} — ${d.severity}`,
    });

    await this.send(
      d.adminEmail,
      `${dot} ${friendlyService} credits at ${d.balance} ${d.unit}`,
      html,
    );

    // SMS body — kept under 160 chars for single-segment delivery so
    // the alarm reaches the operator's lock screen without truncation.
    return `ALL Outdoor: ${friendlyService} credits at ${d.balance} ${d.unit}. Top up: ${url}`;
  }

  // ---------------------------------------------------------------
  // ---------------------------------------------------------------
  // Dispatch SLA — 48h since payment, seller hasn't dispatched yet.
  // One-shot nudge with the auto-refund deadline spelled out so the
  // seller knows what happens if they ignore it.
  // ---------------------------------------------------------------
  async dispatchNudgeSeller(d: {
    sellerEmail: string;
    sellerName: string;
    sellerPhone?: string | null;
    listingTitle: string;
    transactionId: string;
    hoursElapsed: number;
    autoRefundDays: number;
  }) {
    // In-app + push only — Bob Go owns shipping messages; this row still
    // warns the seller about the auto-refund deadline and strike.
    await this.persistByEmail(d.sellerEmail, {
      category: 'SELLER',
      type: 'dispatch_nudge',
      title: 'Dispatch needed — soon',
      body: `${d.listingTitle} — ${d.hoursElapsed}h since payment. Auto-refund in ${d.autoRefundDays} day${d.autoRefundDays === 1 ? '' : 's'}.`,
      url: `/transactions/${d.transactionId}`,
      iconKey: 'dispatch',
      linkedType: 'transaction',
      linkedId: d.transactionId,
      dismissible: false,
    });
  }

  // ---------------------------------------------------------------
  // Delivery obligation + cost warning.
  //
  // Sent ONCE, after the buyer's cooling-off window, to the seller of a paid
  // order that still has not shipped. This is the seller's ONLY notice under
  // clause 11 that a failure to deliver lets us recover the refund's gateway
  // cost and any committed courier charge from their next sale. Email only,
  // by operator decision 2026-10-27 — no inbox row, no SMS.
  // ---------------------------------------------------------------
  async deliveryObligationSeller(d: {
    sellerEmail: string;
    sellerName: string;
    listingTitle: string;
    transactionId: string;
    buyerTotal: number;
    shippingCost: number;
    shipmentCommitted: boolean;
  }) {
    const handling = Math.max(
      0,
      Math.round(Math.max(0, d.buyerTotal) * 0.04),
    );
    const shipping = d.shipmentCommitted ? Math.max(0, d.shippingCost) : 0;
    const total = handling + shipping;
    const txUrl = `${this.appUrl}/transactions/${d.transactionId}`;
    const html = this.email({
      status: { tone: 'pending', label: 'Action needed' },
      headline: 'Deliver the item you sold',
      body:
        `Hi ${b(d.sellerName)}, the buyer's cooling-off period for ` +
        `${b(d.listingTitle)} has passed, and the order is now yours to ` +
        `fulfil. If you do not deliver it, we refund the buyer in full and ` +
        `recover our costs from your next sale: ${b(formatRand(handling))} ` +
        `(4% of what the buyer paid, covering the payment-gateway cost of the ` +
        `refund)${
          shipping > 0
            ? ` plus ${b(formatRand(shipping))} for the courier waybill that is ` +
              `already booked`
            : ''
        }. Total ${b(formatRand(total))}. These terms are in clause 11 of our ` +
        `Terms of Service.`,
      rows: [
        { label: 'Reference', value: d.transactionId.slice(-8).toUpperCase() },
        { label: 'Gateway recovery (4%)', value: formatRand(handling) },
        ...(shipping > 0
          ? [{ label: 'Committed courier', value: formatRand(shipping) }]
          : []),
        { label: 'Recoverable from next sale', value: formatRand(total) },
      ],
      cta: { label: 'View the order', url: txUrl },
      preheader: `Deliver ${d.listingTitle} to avoid a cost recovery on your next sale`,
    });
    await this.send(
      d.sellerEmail,
      'Deliver your sold item — ' + d.listingTitle,
      html,
    );
  }

  // ---------------------------------------------------------------
  // FLOW-F4 (H15) — DEALER_TRANSFER stall nudge. A firearm sale routes
  // through a licensed dealer, not a courier, so the standard dispatch
  // nudge above (parcel / auto-refund / strike) is wrong for it. This
  // reminds the seller to complete the dealer hand-off so the transfer
  // can be verified and the buyer's held payment can be released. There
  // is NO auto-refund on this path (dealer logistics run long + firearm-
  // specific judgment), so the copy never threatens one.
  // ---------------------------------------------------------------
  async dealerTransferStallNudgeSeller(d: {
    sellerEmail: string;
    sellerName: string;
    sellerPhone?: string | null;
    listingTitle: string;
    transactionId: string;
    daysElapsed: number;
  }) {
    const txUrl = `${this.appUrl}/transactions/${d.transactionId}`;
    await this.persistByEmail(d.sellerEmail, {
      category: 'SELLER',
      type: 'dealer_transfer_stall_nudge',
      title: 'Complete the dealer transfer',
      body: `${d.listingTitle} — the buyer paid ${d.daysElapsed} day${d.daysElapsed === 1 ? '' : 's'} ago. Hand the firearm to the dealer so the transfer can be verified and your payment released.`,
      url: `/transactions/${d.transactionId}`,
      iconKey: 'dispatch',
      linkedType: 'transaction',
      linkedId: d.transactionId,
      dismissible: false,
    });
    const html = this.email({
      status: { tone: 'pending', label: 'Action needed' },
      headline: 'Complete the dealer transfer',
      body: `Hi ${b(d.sellerName)}, the buyer paid for ${b(d.listingTitle)} ${b(d.daysElapsed + ' days')} ago and their payment is being held until the licensed-dealer transfer is completed. Please arrange to hand the firearm to the dealer and have the SAPS 534 processed so the transfer can be verified — your payment is released once verification passes. If you can't complete the transfer for any reason, contact support so we can resolve it with the buyer.`,
      rows: [
        { label: 'Reference', value: d.transactionId.slice(-8).toUpperCase() },
        { label: 'Buyer paid', value: `${d.daysElapsed} days ago` },
      ],
      cta: { label: 'View order', url: txUrl },
      preheader: `Complete the dealer transfer for ${d.listingTitle}`,
    });
    await this.send(
      d.sellerEmail,
      'Action needed: complete the dealer transfer for ' + d.listingTitle,
      html,
    );
    await this.sendSms(
      d.sellerPhone,
      `ALL Outdoor: ${truncate(d.listingTitle, 30)} — buyer paid ${d.daysElapsed}d ago. Complete the dealer transfer to release your payment: ${txUrl}`,
      `dt-stall-nudge-${d.transactionId}`,
    );
  }

  // ---------------------------------------------------------------
  // Buyer: collection-confirm reminder (FLOW-F6 / H6). A COLLECTION order
  // the seller accepted but the buyer never confirmed collection on — funds
  // sit HELD. One-shot, idempotent via collectionConfirmNudgedAt on the cron
  // side. Reminds the buyer to arrange the pickup (seller contact is on the
  // order page) and tap Confirm collection, which releases the seller's
  // payment. NO auto-refund on this path.
  // ---------------------------------------------------------------
  async collectionConfirmNudgeBuyer(d: {
    buyerEmail: string;
    buyerName: string;
    buyerPhone?: string | null;
    listingTitle: string;
    transactionId: string;
    daysElapsed: number;
  }) {
    const txUrl = `${this.appUrl}/transactions/${d.transactionId}`;
    await this.persistByEmail(d.buyerEmail, {
      category: 'BUYER',
      type: 'collection_confirm_nudge',
      title: 'Confirm your collection',
      body: `${d.listingTitle} — arrange the pickup and tap Confirm collection to release the seller's payment.`,
      url: `/transactions/${d.transactionId}`,
      iconKey: 'transaction',
      linkedType: 'transaction',
      linkedId: d.transactionId,
      dismissible: false,
    });
    const html = this.email({
      status: { tone: 'pending', label: 'Action needed' },
      headline: 'Confirm your collection',
      body: `Hi ${b(d.buyerName)}, you paid for ${b(d.listingTitle)} ${b(d.daysElapsed + ' days')} ago and it's waiting to be collected. This is an in-person collection — the seller's contact details are on your order page. Please arrange the pickup, and once you have the item tap <b>Confirm collection</b> so the seller's payment can be released. If the seller never hands the item over, you can raise a dispute from the same page; for condition or description issues, message the seller directly.`,
      rows: [
        { label: 'Reference', value: d.transactionId.slice(-8).toUpperCase() },
        { label: 'Paid', value: `${d.daysElapsed} days ago` },
      ],
      cta: { label: 'View order', url: txUrl },
      preheader: `Confirm your collection for ${d.listingTitle}`,
    });
    await this.send(
      d.buyerEmail,
      'Action needed: confirm your collection for ' + d.listingTitle,
      html,
    );
    await this.sendSms(
      d.buyerPhone,
      `ALL Outdoor: ${truncate(d.listingTitle, 30)} is waiting for collection. Arrange pickup (seller contact on your order page) and tap Confirm collection: ${txUrl}`,
      `collection-confirm-nudge-${d.transactionId}`,
    );
  }

  // ---------------------------------------------------------------
  // An auction winner blew the 24h pay window — offer the SELLER the chance
  // to hand it to the runner-up at that bidder's own highest bid, one tap,
  // no sign-in. Previously the seller was just told to relist and start a
  // fresh 7-day auction to reach a buyer the platform already had.
  // Action-required (not dismissible): there is a real decision to make and
  // a short window to make it in.
  // ---------------------------------------------------------------
  async auctionRunnerUpAvailable(d: {
    sellerEmail: string;
    sellerName: string;
    sellerPhone?: string | null;
    listingTitle: string;
    listingId: string;
    amount: number;
    /** The runner-up's USERNAME — never their real name. */
    bidderName: string;
    hoursToDecide: number;
    actionUrl?: string;
  }) {
    const url = d.actionUrl ?? `${this.appUrl}/my/listings`;
    await this.persistByEmail(d.sellerEmail, {
      category: 'SELLER',
      type: 'auction_runner_up_available',
      title: 'Offer it to the next bidder?',
      body: `The winner of ${d.listingTitle} didn't pay. ${d.bidderName} bid ${formatRand(d.amount)} — offer it to them instead of relisting.`,
      url: d.actionUrl ?? '/my/listings',
      iconKey: 'auction',
      linkedType: 'listing',
      linkedId: d.listingId,
      dismissible: false,
      forcePush: true,
    });
    const html = this.email({
      status: { tone: 'pending', label: 'Decision needed' },
      headline: 'Your auction has a second buyer waiting',
      body: `Hi ${b(d.sellerName)}, the winning bidder on ${b(d.listingTitle)} didn't pay within the 24-hour window, so the sale lapsed and a strike was recorded against them. You don't have to start over: ${b(d.bidderName)} bid ${b(formatRand(d.amount))} on the same item. Offer it to them at that price and they get the usual 24 hours to pay — if they don't, nothing is lost and you can still relist. You have about ${b(String(d.hoursToDecide) + ' hours')} to decide.`,
      rows: [
        { label: 'Item', value: d.listingTitle },
        { label: 'Next-highest bid', value: formatRand(d.amount) },
        { label: 'Bidder', value: d.bidderName },
      ],
      cta: { label: 'Review and decide', url },
      preheader: `${d.bidderName} bid ${formatRand(d.amount)} on ${d.listingTitle}`,
    });
    await this.send(
      d.sellerEmail,
      `Second buyer for ${d.listingTitle} — offer it to them?`,
      html,
    );
    if (d.actionUrl) {
      await this.sendSms(
        d.sellerPhone,
        `ALL Outdoor: winner didn't pay for ${truncate(d.listingTitle, 22)}. Next bidder offered R${Math.round(d.amount / 100)}. Sell to them? ${d.actionUrl}`,
        `runner-up-${d.listingId}`,
      );
    }
  }

  // ---------------------------------------------------------------
  // Complaint status/outcome changed — tell the person who lodged it.
  // adminUpdate used to record the verdict and resolve the admin alert but
  // never contact the user, so a buyer whose payout-affecting complaint froze
  // an order only learned the result if they happened to revisit /complaints.
  // On a marketplace where the complaint held someone's money, silence reads
  // as being ignored and comes back as a second ticket.
  // ---------------------------------------------------------------
  async complaintStatusChanged(d: {
    email: string;
    name: string;
    /** Only passed for payout-affecting cases — those get an SMS too. */
    phone?: string | null;
    referenceNumber: string;
    subject: string;
    status: string;
    outcome?: string | null;
    heldPayout: boolean;
  }) {
    const resolved = d.status === 'RESOLVED' || d.status === 'CLOSED';
    const needsUser = d.status === 'AWAITING_USER';
    // /account/complaints is the member page where a case is actually read,
    // replied to and tracked. /complaints is the static legal/explainer page —
    // linking a status change there dropped the member on prose with no case.
    const url = `${this.appUrl}/account/complaints`;
    const pretty = d.status.replace(/_/g, ' ').toLowerCase();

    // ⚠️ SUPERSEDE FIRST — this is what makes the row terminable. The
    // AWAITING_USER variant is dismissible:false, and there is NO action
    // handler that resolves a complaint by entity (unlike offers, sales and
    // shipments). Without this, the only thing that could ever clear the row
    // was another status change — so a case that ended on AWAITING_USER, or
    // was abandoned, left an un-dismissible row inflating the member's bell
    // badge for good. Resolving here makes each status change the single
    // current state of the case: the previous row is retired, the new one is
    // written below.
    await this.resolveByEntity('complaint', d.referenceNumber, {
      types: ['complaint_status_changed'],
      resolvedBy: 'auto_expired',
    });

    await this.persistByEmail(d.email, {
      category: 'ACCOUNT',
      type: 'complaint_status_changed',
      title: needsUser
        ? `We need more info on ${d.referenceNumber}`
        : `Complaint ${d.referenceNumber} ${resolved ? 'resolved' : 'updated'}`,
      body: needsUser
        ? `We've replied to your complaint about ${d.subject} and need something from you to continue.`
        : `Your complaint about ${d.subject} is now ${pretty}.`,
      url: '/account/complaints',
      iconKey: 'transaction',
      linkedType: 'complaint',
      linkedId: d.referenceNumber,
      // Awaiting-user is a real to-do; a verdict is informational.
      dismissible: !needsUser,
      forcePush: needsUser || d.heldPayout,
    });

    const html = this.email({
      status: {
        tone: needsUser ? 'pending' : resolved ? 'success' : 'pending',
        label: needsUser ? 'Action needed' : resolved ? 'Resolved' : 'Updated',
      },
      headline: needsUser
        ? 'We need a bit more from you'
        : `Your complaint is ${pretty}`,
      body: needsUser
        ? `Hi ${b(d.name)}, we're working on ${b(d.referenceNumber)} (${b(d.subject)}) and need more information from you before we can finish. Open your complaints page to see what we've asked for and reply there.`
        : `Hi ${b(d.name)}, your complaint ${b(d.referenceNumber)} about ${b(d.subject)} is now ${b(pretty)}.` +
          (d.outcome ? ` Outcome: ${b(d.outcome)}` : '') +
          (d.heldPayout
            ? ` This case was holding the payment on the related order; that hold is reviewed as part of the outcome.`
            : '') +
          ` If you don't think this is right, reply to this email and we'll take another look.`,
      rows: [
        { label: 'Case', value: d.referenceNumber },
        { label: 'Status', value: pretty },
      ],
      cta: { label: 'View my complaints', url },
      preheader: needsUser
        ? `${d.referenceNumber} needs more information`
        : `${d.referenceNumber} is now ${pretty}`,
    });
    await this.send(
      d.email,
      needsUser
        ? `Action needed on complaint ${d.referenceNumber}`
        : `Complaint ${d.referenceNumber} — ${pretty}`,
      html,
    );

    // SMS reserved for cases that froze money (or need the user to act) —
    // a status change on an ordinary account complaint doesn't warrant one.
    if (d.phone && (d.heldPayout || needsUser)) {
      await this.sendSms(
        d.phone,
        needsUser
          ? `ALL Outdoor: we need more info on complaint ${d.referenceNumber}. Reply here: ${url}`
          : `ALL Outdoor: complaint ${d.referenceNumber} is now ${pretty}. Details: ${url}`,
        `complaint-status-${d.referenceNumber}`,
      );
    }
  }

  // ---------------------------------------------------------------
  // A buyer raised a condition/description concern about an item. This is
  // between the buyer and the seller — no platform refund and no payout hold.
  // The seller is told so they can resolve it directly. Email only: no inbox
  // row, no complaint body or evidence, and no buyer identity.
  // ---------------------------------------------------------------
  async complaintConcernForSeller(d: {
    email: string;
    name: string;
    listingTitle: string;
    referenceNumber: string;
  }) {
    const url = `${this.appUrl}/my/sales`;
    const html = this.email({
      status: { tone: 'pending', label: 'Buyer concern' },
      headline: 'A buyer raised a concern',
      body: `Hi ${b(d.name)}, a buyer raised a concern about ${b(d.listingTitle)}. This does not affect your payment. Please message the buyer from the order page and resolve it between you.`,
      rows: [{ label: 'Reference', value: d.referenceNumber }],
      cta: { label: 'Open my sales', url },
      preheader: `Buyer concern about ${d.listingTitle}`,
    });
    await this.send(d.email, 'Buyer concern: ' + d.listingTitle, html);
  }

  // ---------------------------------------------------------------
  // Courier confirm-receipt reminder ladder (operator, 2026-12-07).
  //
  // T=0: shippingDelivered() writes the in-app "Delivered — confirm receipt"
  // row and pushes it. Phase 1 (12h later, still HELD and unconfirmed) sends a
  // push reminder; when the buyer has no push subscription or is not in the
  // installed app it also sends the SMS with the direct confirm link. Phase 2
  // (12h after phase 1) sends SMS + email. Confirming resolves the in-app row
  // and stops the ladder. The ladder sits inside the 48h review window: a
  // courier sale still HELD and undisputed at delivered + 48h auto-releases
  // (TransactionsService.autoReleaseDeliveredCourierOrders, run from the same
  // hourly sweep after these reminders and the 24h admin alert).
  // ---------------------------------------------------------------
  async confirmReceiptFirstReminder(d: {
    transactionId: string;
    buyerId: string;
    buyerEmail: string;
    buyerName: string;
    buyerPhone?: string | null;
    listingTitle: string;
    pushEnabled: boolean;
    appInstalled: boolean;
  }) {
    const txUrl = `${this.appUrl}/transactions/${d.transactionId}`;
    if (d.pushEnabled) {
      void this.push
        .sendToUser(
          d.buyerId,
          'BUYER',
          {
            title: 'Delivered — confirm receipt',
            body: `${d.listingTitle} was delivered. Please confirm you received it. If you don't confirm or raise a dispute within 48 hours, payment releases automatically.`,
            url: `/transactions/${d.transactionId}`,
            tag: `transaction:${d.transactionId}`,
          },
          // Action-required reminder: urgent (bypasses the daily cap, still
          // held by quiet hours). The SMS fallback below is decided solely by
          // pushEnabled/appInstalled — never by mutes, quiet hours or the cap.
          { urgent: true, kind: 'DIRECT' },
        )
        .catch((err) => {
          this.logger.debug(
            `confirm-receipt push for ${d.transactionId} failed silently: ${(err as Error).message}`,
          );
        });
    }
    if (!d.pushEnabled || !d.appInstalled) {
      await this.sendSms(
        d.buyerPhone,
        `ALL Outdoor: ${truncate(d.listingTitle, 22)} delivered. Confirm receipt or report non-delivery within 48h; after that, payment releases automatically: ${txUrl}`,
        `confirm-receipt-12h-${d.transactionId}`,
        { critical: true },
      );
    }
  }

  async confirmReceiptFinalReminder(d: {
    transactionId: string;
    buyerEmail: string;
    buyerName: string;
    buyerPhone?: string | null;
    listingTitle: string;
  }) {
    const txUrl = `${this.appUrl}/transactions/${d.transactionId}`;
    const html = this.email({
      status: { tone: 'pending', label: 'Action needed' },
      headline: 'Confirm you received your order',
      body: `Hi ${b(d.buyerName)}, ${b(d.listingTitle)} was marked delivered. Please confirm you received it. If it never arrived, <b>raise a dispute</b> from the same page — for condition or description issues, message the seller from the order page. If you don't confirm or raise a dispute within 48 hours of delivery, payment is released to the seller automatically.`,
      rows: [
        { label: 'Reference', value: d.transactionId.slice(-8).toUpperCase() },
      ],
      cta: { label: 'Confirm receipt', url: txUrl },
      preheader: `Confirm you received ${d.listingTitle}`,
    });
    await this.send(
      d.buyerEmail,
      'Reminder: confirm you received ' + d.listingTitle,
      html,
    );
    await this.sendSms(
      d.buyerPhone,
      `ALL Outdoor reminder: ${truncate(d.listingTitle, 22)} delivered. Confirm receipt or report non-delivery within 48h — after that, payment releases automatically: ${txUrl}`,
      `confirm-receipt-24h-${d.transactionId}`,
      { critical: true },
    );
  }

  // ---------------------------------------------------------------
  // Dispatch SLA — auto-refund fired. Two emails (buyer gets the
  // "good news, your money is back" message; seller gets the strike
  // warning).
  // ---------------------------------------------------------------
  async orderAutoRefunded(d: {
    listingTitle: string;
    transactionId: string;
    buyerTotal: number;
    buyer: { email: string; firstName: string | null; phone: string | null };
    seller: { email: string; firstName: string | null; phone: string | null };
    // FLOW-F2 — rail-aware refund copy (see saleRejectedBuyer).
    manualEft?: boolean;
    needsBankDetails?: boolean;
  }) {
    const txUrl = `${this.appUrl}/transactions/${d.transactionId}`;
    const buyerName = d.buyer.firstName ?? 'Buyer';
    const sellerName = d.seller.firstName ?? 'Seller';

    // FLOW-F2 — rail-aware refund copy (see saleRejectedBuyer).
    const refundLine = d.needsBankDetails
      ? `A refund of ${b(formatRand(d.buyerTotal))} has been approved — but we don't have your bank details yet, so we can't pay it out. Add your bank account under Profile → Banking details and the refund goes into the next daily payment run.`
      : d.manualEft
        ? `We've refunded ${b(formatRand(d.buyerTotal))} — it will be paid by EFT to your bank account in the next daily payment run (1–3 business days).`
        : `We've refunded ${b(formatRand(d.buyerTotal))} back to your card. The funds should reflect in ${REFUND_ETA}.`;
    if (d.needsBankDetails) {
      await this.persistByEmail(d.buyer.email, {
        category: 'BUYER',
        type: 'refund_needs_bank_details',
        title: 'Refund approved — add your bank details',
        body: `${d.listingTitle} — add your bank details so we can EFT your ${formatRand(d.buyerTotal)} refund`,
        url: '/profile/edit',
        iconKey: 'transaction',
        linkedType: 'transaction',
        linkedId: d.transactionId,
        dismissible: false,
      });
    }
    const buyerHtml = this.email({
      status: d.needsBankDetails
        ? { tone: 'pending', label: 'Action needed' }
        : { tone: 'success', label: 'Refunded' },
      headline: d.needsBankDetails
        ? 'Refund approved — we need your bank details'
        : 'Order refunded',
      body: `Hi ${b(buyerName)}, the seller of ${b(d.listingTitle)} didn't dispatch within our 7-day window. ${refundLine} Sorry for the trouble — the listing is back on the marketplace if you want to browse alternatives.`,
      rows: [
        { label: 'Reference', value: d.transactionId.slice(-8).toUpperCase() },
        { label: 'Amount', value: formatRand(d.buyerTotal) },
        {
          label: 'Refund destination',
          value: d.manualEft ? 'Your bank account (EFT)' : 'Original payment card',
        },
      ],
      cta: d.needsBankDetails
        ? { label: 'Add bank details', url: `${this.appUrl}/profile/edit` }
        : { label: 'Browse listings', url: `${this.appUrl}/` },
      preheader: d.needsBankDetails
        ? 'Action needed — add bank details for your refund'
        : `Refunded ${formatRand(d.buyerTotal)} for ${d.listingTitle}`,
    });
    await this.send(d.buyer.email, 'Refunded: ' + d.listingTitle, buyerHtml);
    await this.sendSms(
      d.buyer.phone,
      d.needsBankDetails
        ? `ALL Outdoor: ${truncate(d.listingTitle, 30)} not dispatched — refund approved. Add your bank details at alloutdoor.co.za/profile/edit so we can pay it.`
        : `ALL Outdoor: ${truncate(d.listingTitle, 30)} not dispatched. Refunded ${formatRand(d.buyerTotal)}${d.manualEft ? ' by EFT (1-3 business days)' : ' to your card'}.`,
      `auto-refund-buyer-${d.transactionId}`,
    );

    const sellerHtml = this.email({
      status: { tone: 'error', label: 'Strike added' },
      headline: 'Auto-refund issued — strike added',
      body: `Hi ${b(sellerName)}, you didn't dispatch ${b(d.listingTitle)} within the 7-day window. The buyer has been refunded and a dispatch strike has been added to your account. Three strikes triggers a manual review and possible suspension. If something genuinely went wrong, contact support before it happens again.`,
      rows: [
        { label: 'Reference', value: d.transactionId.slice(-8).toUpperCase() },
      ],
      cta: { label: 'Open order', url: txUrl },
      preheader: `${d.listingTitle} auto-refunded — strike added`,
    });
    await this.send(
      d.seller.email,
      'Auto-refund: ' + d.listingTitle,
      sellerHtml,
    );
    await this.sendSms(
      d.seller.phone,
      `ALL Outdoor: ${truncate(d.listingTitle, 30)} auto-refunded (no dispatch). Strike added.`,
      `auto-refund-seller-${d.transactionId}`,
    );
  }

  // ---------------------------------------------------------------
  // Buyer cancelled a paid-but-undispatched order (Phase 4 P4.2).
  // Confirms the refund to the buyer and tells the seller the order is
  // off + the item is back on the marketplace. NO strike — a buyer
  // changing their mind is not the seller's fault.
  // ---------------------------------------------------------------
  // ---------------------------------------------------------------
  // Cancellation REQUEST (Phase 4 rework). The buyer has asked to cancel a
  // paid, undispatched order. Nothing is refunded yet — the order is FROZEN
  // and support resolves it. Tell the seller to stand down (no accept / no
  // dispatch) and confirm to the buyer that we've got it.
  // ---------------------------------------------------------------
  async orderCancellationRequested(d: {
    listingTitle: string;
    transactionId: string;
    buyerTotal: number;
    reason: string;
    buyer: { email: string; firstName: string | null; phone: string | null };
    seller: { email: string; firstName: string | null; phone: string | null };
  }) {
    const txUrl = `${this.appUrl}/transactions/${d.transactionId}`;
    const buyerName = d.buyer.firstName ?? 'there';
    const sellerName = d.seller.firstName ?? 'Seller';

    // Buyer — in-app + email confirmation that the request is in and the
    // order is frozen (no money moved yet).
    await this.persistByEmail(d.buyer.email, {
      category: 'BUYER',
      type: 'cancellation_requested_buyer',
      title: 'Cancellation requested — order frozen',
      body: `${d.listingTitle} — we've frozen your order and notified the seller. Support will review your cancellation.`,
      url: txUrl,
      iconKey: 'transaction',
      linkedType: 'transaction',
      linkedId: d.transactionId,
      dismissible: false,
    });
    const buyerHtml = this.email({
      status: { tone: 'pending', label: 'Frozen — under review' },
      headline: 'Cancellation requested',
      body: `Hi ${b(buyerName)}, we've frozen your order for ${b(d.listingTitle)} and told the seller not to dispatch. Our support team will review your request and process any refund due. You'll hear from us shortly.`,
      rows: [
        { label: 'Reference', value: d.transactionId.slice(-8).toUpperCase() },
        { label: 'Order total', value: formatRand(d.buyerTotal) },
      ],
      cta: { label: 'Open order', url: txUrl },
      preheader: `Cancellation requested for ${d.listingTitle}`,
    });
    await this.send(d.buyer.email, 'Cancellation requested: ' + d.listingTitle, buyerHtml);

    // Seller — email + SMS: stand down, the order is frozen.
    const sellerHtml = this.email({
      status: { tone: 'pending', label: 'Cancellation requested' },
      headline: 'Buyer requested a cancellation — do not dispatch',
      body: `Hi ${b(sellerName)}, the buyer has requested to cancel ${b(d.listingTitle)}. The order is frozen and our support team is reviewing it — please DO NOT accept or dispatch while it is frozen. If the order is not cancelled, we'll let you know.`,
      rows: [
        { label: 'Reference', value: d.transactionId.slice(-8).toUpperCase() },
        { label: 'Buyer reason', value: truncate(d.reason, 120) },
      ],
      cta: { label: 'Open order', url: txUrl },
      preheader: `${d.listingTitle} — buyer requested cancellation, order frozen`,
    });
    await this.send(d.seller.email, 'Cancellation requested: ' + d.listingTitle, sellerHtml);
    await this.sendSms(
      d.seller.phone,
      `ALL Outdoor: buyer requested to cancel ${truncate(d.listingTitle, 30)}. Order frozen — DO NOT dispatch. Support is reviewing.`,
      `cancel-request-seller-${d.transactionId}`,
    );
  }

  // ---------------------------------------------------------------
  // New buyer↔seller message (Phase 4 W4 conversations). In-app + email —
  // deliberately NOT SMS (message traffic is high-frequency and low-stakes).
  // ---------------------------------------------------------------
  async newMessage(d: {
    recipientEmail: string;
    recipientName: string;
    listingTitle: string;
    transactionId: string;
    senderIsBuyer: boolean;
  }) {
    const sender = d.senderIsBuyer ? 'Buyer' : 'Seller';
    await this.persistByEmail(d.recipientEmail, {
      category: d.senderIsBuyer ? 'SELLER' : 'BUYER',
      type: 'new_message',
      title: 'New message',
      body: `${sender} sent you a message about ${d.listingTitle}.`,
      url: `/transactions/${d.transactionId}`,
      iconKey: 'transaction',
      linkedType: 'transaction',
      linkedId: d.transactionId,
      dismissible: true,
      // Messages are the one informational event a member expects to feel
      // immediately. The row stays dismissible, but it still pushes.
      forcePush: true,
    });
  }

  async orderCancelledByBuyer(d: {
    listingTitle: string;
    transactionId: string;
    buyerTotal: number;
    reason: string;
    buyer: { email: string; firstName: string | null; phone: string | null };
    seller: { email: string; firstName: string | null; phone: string | null };
    // FLOW-F2 — rail-aware refund copy (see saleRejectedBuyer).
    manualEft?: boolean;
    needsBankDetails?: boolean;
  }) {
    const txUrl = `${this.appUrl}/transactions/${d.transactionId}`;
    const buyerName = d.buyer.firstName ?? 'there';
    const sellerName = d.seller.firstName ?? 'Seller';

    const refundLine = d.needsBankDetails
      ? `Your refund of ${b(formatRand(d.buyerTotal))} is approved — but we don't have your bank details yet, so we can't pay it out. Add your bank account under Profile → Banking details and it goes into the next daily payment run.`
      : d.manualEft
        ? `We've refunded ${b(formatRand(d.buyerTotal))} — it will be paid by EFT to your bank account in the next daily payment run (1–3 business days).`
        : `We've refunded ${b(formatRand(d.buyerTotal))} to your card. Allow ${REFUND_ETA} for it to reflect.`;
    if (d.needsBankDetails) {
      await this.persistByEmail(d.buyer.email, {
        category: 'BUYER',
        type: 'refund_needs_bank_details',
        title: 'Refund approved — add your bank details',
        body: `${d.listingTitle} — add your bank details so we can EFT your ${formatRand(d.buyerTotal)} refund`,
        url: '/profile/edit',
        iconKey: 'transaction',
        linkedType: 'transaction',
        linkedId: d.transactionId,
        dismissible: false,
      });
    }
    const buyerHtml = this.email({
      status: d.needsBankDetails
        ? { tone: 'pending', label: 'Action needed' }
        : { tone: 'success', label: 'Cancelled & refunded' },
      headline: d.needsBankDetails
        ? 'Order cancelled — we need your bank details to refund you'
        : 'Order cancelled',
      body: `Hi ${b(buyerName)}, we've cancelled your order for ${b(d.listingTitle)}. ${refundLine}`,
      rows: [
        { label: 'Reference', value: d.transactionId.slice(-8).toUpperCase() },
        { label: 'Refund', value: formatRand(d.buyerTotal) },
        {
          label: 'Refund destination',
          value: d.manualEft ? 'Your bank account (EFT)' : 'Original payment card',
        },
      ],
      cta: d.needsBankDetails
        ? { label: 'Add bank details', url: `${this.appUrl}/profile/edit` }
        : { label: 'Browse listings', url: `${this.appUrl}/` },
      preheader: d.needsBankDetails
        ? 'Action needed — add bank details for your refund'
        : `Cancelled & refunded ${formatRand(d.buyerTotal)} for ${d.listingTitle}`,
    });
    await this.send(d.buyer.email, 'Order cancelled: ' + d.listingTitle, buyerHtml);
    await this.sendSms(
      d.buyer.phone,
      d.needsBankDetails
        ? `ALL Outdoor: order for ${truncate(d.listingTitle, 30)} cancelled. Add your bank details at alloutdoor.co.za/profile/edit so we can EFT your ${formatRand(d.buyerTotal)} refund.`
        : `ALL Outdoor: order for ${truncate(d.listingTitle, 30)} cancelled. ${formatRand(d.buyerTotal)} refunded${d.manualEft ? ' by EFT (1-3 business days)' : ' to your card'}.`,
      `buyer-cancel-buyer-${d.transactionId}`,
    );

    const sellerHtml = this.email({
      status: { tone: 'pending', label: 'Order cancelled' },
      headline: 'Buyer cancelled — item relisted',
      body: `Hi ${b(sellerName)}, the buyer cancelled their order for ${b(d.listingTitle)} before you dispatched it. The funds held have been returned to them and your listing is back on the marketplace — no action needed and no strike to your account.`,
      rows: [
        { label: 'Reference', value: d.transactionId.slice(-8).toUpperCase() },
        { label: 'Buyer reason', value: truncate(d.reason, 120) },
      ],
      cta: { label: 'Open order', url: txUrl },
      preheader: `${d.listingTitle} cancelled by buyer — relisted`,
    });
    await this.send(d.seller.email, 'Buyer cancelled: ' + d.listingTitle, sellerHtml);
    await this.sendSms(
      d.seller.phone,
      `ALL Outdoor: buyer cancelled ${truncate(d.listingTitle, 30)} before dispatch. It's back on the marketplace. No strike.`,
      `buyer-cancel-seller-${d.transactionId}`,
    );
  }

  // ---------------------------------------------------------------
  // A Peach card pre-authorisation was not accepted within 48h: the hold was
  // released, the buyer was never charged, and the listing is live again.
  async preauthExpiredSeller(d: {
    sellerEmail: string;
    sellerName: string;
    sellerPhone: string | null;
    listingTitle: string;
    transactionId: string;
  }) {
    const txUrl = `${this.appUrl}/transactions/${d.transactionId}`;
    await this.persistByEmail(d.sellerEmail, {
      category: 'SELLER',
      type: 'sale_preauth_expired',
      title: 'Sale cancelled — not accepted in time',
      body: `${d.listingTitle} — the card hold was released and the buyer was not charged. Your listing is back on the marketplace.`,
      url: `/transactions/${d.transactionId}`,
      iconKey: 'transaction',
      linkedType: 'transaction',
      linkedId: d.transactionId,
      dismissible: true,
    });
    const html = this.email({
      status: { tone: 'pending', label: 'Cancelled' },
      headline: 'Sale cancelled — card hold released',
      body: `Hi ${b(d.sellerName)}, ${b(d.listingTitle)} was not accepted within the 48-hour window. The buyer's card was only authorised, so the hold has been released and they were not charged. Your listing is back on the marketplace.`,
      rows: [
        { label: 'Reference', value: d.transactionId.slice(-8).toUpperCase() },
        { label: 'Item', value: truncate(d.listingTitle, 60) },
      ],
      cta: { label: 'Open order', url: txUrl },
      preheader: `${d.listingTitle} — not accepted in time`,
    });
    await this.send(
      d.sellerEmail,
      'Sale cancelled — not accepted in time: ' + d.listingTitle,
      html,
    );
    await this.sendSms(
      d.sellerPhone,
      `ALL Outdoor: ${truncate(d.listingTitle, 30)} was not accepted within 48h. The buyer was not charged and it's back on the marketplace.`,
      `preauth-expired-seller-${d.transactionId}`,
    );
  }

  // ---------------------------------------------------------------
  // M3 — admin issued a FULL refund on a held order. The seller did
  // nothing wrong (admin decision), so this is a neutral 'refunded +
  // relisted, no strike' note — mirrors the buyer-cancel seller email.
  // Fire-and-forget from admin.refundTransaction on the fully-refunded
  // branch only (a partial leaves the sale live).
  // ---------------------------------------------------------------
  async refundIssuedSeller(d: {
    sellerEmail: string;
    sellerName: string;
    sellerPhone: string | null;
    listingTitle: string;
    transactionId: string;
    /** Uncaptured card pre-authorisation was released — the buyer was never charged. */
    preauthReleased?: boolean;
  }) {
    const txUrl = `${this.appUrl}/transactions/${d.transactionId}`;
    const preauth = d.preauthReleased === true;
    const html = this.email({
      status: {
        tone: 'pending',
        label: preauth ? 'Card hold released' : 'Order refunded',
      },
      headline: preauth
        ? 'Card hold released — item relisted'
        : 'Order refunded — item relisted',
      body: preauth
        ? `Hi ${b(d.sellerName)}, the card authorisation for ${b(d.listingTitle)} was released by our support team. The buyer was not charged, and your listing is back on the marketplace — no action needed and no strike to your account.`
        : `Hi ${b(d.sellerName)}, the order for ${b(d.listingTitle)} was refunded to the buyer by our support team. The funds held were returned to them and your listing is back on the marketplace — no action needed and no strike to your account.`,
      rows: [
        { label: 'Reference', value: d.transactionId.slice(-8).toUpperCase() },
        { label: 'Item', value: truncate(d.listingTitle, 60) },
      ],
      cta: { label: 'Open order', url: txUrl },
      preheader: preauth
        ? `${d.listingTitle} card hold released — relisted, no strike`
        : `${d.listingTitle} refunded — relisted, no strike`,
    });
    await this.send(
      d.sellerEmail,
      (preauth ? 'Card hold released: ' : 'Order refunded: ') + d.listingTitle,
      html,
    );
    await this.sendSms(
      d.sellerPhone,
      preauth
        ? `ALL Outdoor: the card hold for ${truncate(d.listingTitle, 30)} was released by support. The buyer was not charged. It's back on the marketplace. No strike.`
        : `ALL Outdoor: the order for ${truncate(d.listingTitle, 30)} was refunded by support. It's back on the marketplace. No strike.`,
      `admin-refund-seller-${d.transactionId}`,
    );
  }

  // Seller: a Private Arrangement sale is paid — meet the buyer, tap "Item
  // delivered" after the handover. Funds are held until the buyer confirms.
  //
  // ⚠️ THIS IS THE SELLER'S ONLY ACCEPT-TIME MESSAGE (email + SMS + in-app)
  // and it carries the buyer's contact details: privateArrangeContactReveal
  // deliberately no longer duplicates it.
  async privateArrangeSellerHandover(d: {
    sellerEmail: string;
    sellerName: string;
    sellerPhone: string | null;
    listingTitle: string;
    transactionId: string;
    /** The other party's contact details, so the seller can arrange the meet. */
    buyerName: string;
    buyerPhone: string | null;
    buyerEmail: string;
    /** One-use, seller-scoped /a/<token> handover link. */
    actionUrl?: string;
  }) {
    const txUrl = `${this.appUrl}/transactions/${d.transactionId}`;
    const url = d.actionUrl ?? txUrl;
    const rows: { label: string; value: string }[] = [
      { label: 'Buyer', value: d.buyerName },
    ];
    if (d.buyerPhone) rows.push({ label: 'Buyer phone', value: d.buyerPhone });
    rows.push({ label: 'Buyer email', value: d.buyerEmail });
    rows.push({ label: 'Reference', value: d.transactionId.slice(-8).toUpperCase() });
    await this.persistByEmail(d.sellerEmail, {
      category: 'SELLER',
      type: 'private_arrange_handover',
      title: 'Arrange the handover',
      body: `Meet ${d.buyerName}${d.buyerPhone ? ' (' + d.buyerPhone + ')' : ''} for ${d.listingTitle}. Tap "Item delivered" after the handover — payout releases when they confirm, or automatically 5 days after you accepted.`,
      url,
      iconKey: 'transaction',
      linkedType: 'transaction',
      linkedId: d.transactionId,
      dismissible: true,
    });
    await this.send(
      d.sellerEmail,
      'Arrange the handover: ' + d.listingTitle,
      this.email({
        status: { tone: 'pending', label: 'Action needed' },
        headline: 'Arrange the handover',
        body: `Hi ${b(d.sellerName)}, ${b(d.listingTitle)} is paid. Meet the buyer and tap <b>Item delivered</b> — your payout releases when they confirm receipt, or automatically 5 days after you accepted.`,
        rows,
        cta: { label: 'Open handover', url },
        preheader: `Arrange the handover for ${d.listingTitle}`,
      }),
    );
    await this.sendSms(
      d.sellerPhone,
      `ALL Outdoor: ${truncate(d.listingTitle, 24)} sold to ${truncate(d.buyerName, 18)}${d.buyerPhone ? ' ' + d.buyerPhone : ''}. Meet, then tap Item delivered.${d.actionUrl ? ` ${d.actionUrl}` : ''}`,
      `pa-handover-${d.transactionId}`,
      {
      },
    );
  }

  // ---------------------------------------------------------------
  // PRIVATE_ARRANGE held-funds handover (Phase 4 W2). The seller tapped
  // "Item delivered" — nudge the buyer to confirm receipt (email + SMS +
  // in-app). Confirming releases the payout to the seller.
  // ---------------------------------------------------------------
  async privateArrangeDeliveredNotify(d: {
    buyerEmail: string;
    buyerName: string;
    buyerPhone: string | null;
    listingTitle: string;
    transactionId: string;
    /** One-use, buyer-scoped /a/<token> confirm/dispute link. */
    actionUrl?: string;
  }) {
    const txUrl = `${this.appUrl}/transactions/${d.transactionId}`;
    const url = d.actionUrl ?? txUrl;
    await this.persistByEmail(d.buyerEmail, {
      category: 'BUYER',
      type: 'private_arrange_delivered',
      title: 'Confirm you received your item',
      body: `The seller marked ${d.listingTitle} delivered. Tap "I received it" to release payment.`,
      url,
      iconKey: 'transaction',
      linkedType: 'transaction',
      linkedId: d.transactionId,
      dismissible: false,
    });
    const html = this.email({
      status: { tone: 'pending', label: 'Action needed' },
      headline: 'Did you receive your item?',
      body: `Hi ${b(d.buyerName)}, the seller marked ${b(d.listingTitle)} delivered. If you have it, tap <b>I received it</b> — that releases payment. If it never arrived, report it from the order; we'll hold the funds.`,
      rows: [{ label: 'Reference', value: d.transactionId.slice(-8).toUpperCase() }],
      cta: { label: 'Confirm receipt or dispute', url },
      preheader: `Confirm receipt of ${d.listingTitle}`,
    });
    await this.send(d.buyerEmail, 'Confirm you received: ' + d.listingTitle, html);
    await this.sendSms(
      d.buyerPhone,
      `ALL Outdoor: seller marked ${truncate(d.listingTitle, 30)} delivered. Confirm receipt to release payment, or dispute if it never arrived.${d.actionUrl ? ` Open: ${d.actionUrl}` : ''}`,
      `pa-delivered-${d.transactionId}`,
      {
      },
    );
  }

  // 24h follow-up when the buyer hasn't confirmed after the seller's tap.
  async privateArrangeBuyerReminder(d: {
    buyerEmail: string;
    buyerName: string;
    buyerPhone: string | null;
    listingTitle: string;
    transactionId: string;
    /** Fresh one-use, buyer-scoped /a/<token> confirm/dispute link. */
    actionUrl?: string;
  }) {
    const txUrl = `${this.appUrl}/transactions/${d.transactionId}`;
    const url = d.actionUrl ?? txUrl;
    await this.persistByEmail(d.buyerEmail, {
      category: 'BUYER',
      type: 'private_arrange_reminder',
      title: 'Still need to confirm receipt',
      body: `Please confirm you received ${d.listingTitle}. If it never arrived, report it. Payment auto-releases 5 days after the seller accepted.`,
      url,
      iconKey: 'transaction',
      linkedType: 'transaction',
      linkedId: d.transactionId,
      dismissible: false,
    });
    await this.send(
      d.buyerEmail,
      'Confirm receipt: ' + d.listingTitle,
      this.email({
        status: { tone: 'pending', label: 'Reminder' },
        headline: 'Please confirm you received your item',
        body: `Hi ${b(d.buyerName)}, please confirm you received ${b(d.listingTitle)}. Payment auto-releases 5 days after the seller accepted — if it never arrived, report it instead.`,
        rows: [{ label: 'Reference', value: d.transactionId.slice(-8).toUpperCase() }],
        cta: { label: 'Confirm receipt', url },
        preheader: `Reminder: confirm receipt of ${d.listingTitle}`,
      }),
    );
    await this.sendSms(
      d.buyerPhone,
      `ALL Outdoor: confirm you received ${truncate(d.listingTitle, 30)} — payment auto-releases 5 days after the seller accepted.${d.actionUrl ? ` ${d.actionUrl}` : ''}`,
      `pa-reminder-${d.transactionId}`,
      {
      },
    );
  }

  // ---------------------------------------------------------------
  // A handover dispute was reported. BOTH parties are told, in one short
  // message each: the seller must know her money is frozen, and the buyer must
  // know confirming receipt is how to withdraw a mistake. Until 2026-11-24 this
  // event was silent (admin alert only) and the seller found out by surprise.
  // ---------------------------------------------------------------
  async privateArrangeDisputed(d: {
    listingTitle: string;
    transactionId: string;
    raisedByBuyer: boolean;
    buyer: { email: string; firstName: string | null; phone: string | null };
    seller: { email: string; firstName: string | null; phone: string | null };
  }) {
    const txUrl = `${this.appUrl}/transactions/${d.transactionId}`;
    const ref = d.transactionId.slice(-8).toUpperCase();
    const buyerName = d.buyer.firstName ?? 'there';
    const sellerName = d.seller.firstName ?? 'there';
    const buyerBody = d.raisedByBuyer
      ? `We've frozen the payment for ${d.listingTitle} while we review your report. If you did get the item, tap "I received it" to release it.`
      : `The seller reported that ${d.listingTitle} was not handed over. Payment is frozen while we review. If you did get the item, tap "I received it".`;
    const sellerBody = d.raisedByBuyer
      ? `The buyer reported that ${d.listingTitle} was not handed over. Payment is frozen until support finishes reviewing.`
      : `You reported that ${d.listingTitle} was not handed over. Payment stays frozen while support reviews it.`;

    await this.persistByEmail(d.buyer.email, {
      category: 'BUYER',
      type: 'private_arrange_disputed',
      title: 'Handover under review',
      body: buyerBody,
      url: txUrl,
      iconKey: 'transaction',
      linkedType: 'transaction',
      linkedId: d.transactionId,
      dismissible: false,
    });
    await this.send(
      d.buyer.email,
      'Handover dispute — ' + d.listingTitle,
      this.email({
        status: { tone: 'pending', label: 'Under review' },
        headline: d.raisedByBuyer ? 'Report received' : 'Handover under review',
        body: `Hi ${b(buyerName)}, ${buyerBody}`,
        rows: [{ label: 'Reference', value: ref }],
        cta: { label: 'View order', url: txUrl },
        preheader: `Handover dispute — ${d.listingTitle}`,
      }),
    );
    await this.sendSms(
      d.buyer.phone,
      `ALL Outdoor: payment for ${truncate(d.listingTitle, 28)} is frozen while we review the handover report. Got the item? Tap "I received it": ${txUrl}`,
      `pa-dispute-buyer-${d.transactionId}`,
    );

    await this.persistByEmail(d.seller.email, {
      category: 'SELLER',
      type: 'private_arrange_disputed',
      title: 'Handover under review',
      body: sellerBody,
      url: txUrl,
      iconKey: 'transaction',
      linkedType: 'transaction',
      linkedId: d.transactionId,
      dismissible: false,
    });
    await this.send(
      d.seller.email,
      'Handover dispute — ' + d.listingTitle,
      this.email({
        status: { tone: 'pending', label: 'Payout frozen' },
        headline: 'Handover under review',
        body: `Hi ${b(sellerName)}, ${sellerBody}`,
        rows: [{ label: 'Reference', value: ref }],
        cta: { label: 'View sale', url: txUrl },
        preheader: `Handover dispute — ${d.listingTitle}`,
      }),
    );
    await this.sendSms(
      d.seller.phone,
      `ALL Outdoor: ${truncate(d.listingTitle, 28)} — a handover report was raised, so the payout is frozen while support reviews it. ${txUrl}`,
      `pa-dispute-seller-${d.transactionId}`,
    );
  }

  // ---------------------------------------------------------------
  // PRIVATE_ARRANGE — buyer waived payment protection + opted into a peer
  // arrangement. The seller gets their own handover mail from
  // privateArrangeSellerHandover (which carries the action link), so this
  // method sends only the BUYER the seller's contact details — one accept must
  // not produce two emails to the same person.
  // ---------------------------------------------------------------
  async privateArrangeContactReveal(d: {
    listingTitle: string;
    transactionId: string;
    isFirearm: boolean;
    buyer: {
      email: string;
      firstName: string | null;
      lastName: string | null;
      phone: string | null;
    };
    seller: {
      email: string;
      firstName: string | null;
      lastName: string | null;
      phone: string | null;
    };
    sellerPayout: number;
  }) {
    const txUrl = `${this.appUrl}/transactions/${d.transactionId}`;
    const url = txUrl;
    const where = d.isFirearm ? 'at a SAPS-licensed dealer' : 'in person';
    const buyerName =
      [d.buyer.firstName, d.buyer.lastName].filter(Boolean).join(' ') ||
      'Buyer';
    const sellerName =
      [d.seller.firstName, d.seller.lastName].filter(Boolean).join(' ') ||
      'Seller';
    // Email to the BUYER - reveals SELLER details. The buyer does NOT get a
    // confirm action here: the seller must first mark the handover delivered.
    const buyerRows: { label: string; value: string }[] = [
      { label: 'Seller name', value: sellerName },
    ];
    if (d.seller.phone) {
      buyerRows.push({ label: 'Seller phone', value: d.seller.phone });
    }
    buyerRows.push({ label: 'Seller email', value: d.seller.email });
    const buyerHtml = this.email({
      status: { tone: 'pending', label: 'Awaiting handover' },
      headline: 'Arrange the handover',
      body: `Hi ${b(buyerName)}, ${b(sellerName)} accepted ${b(d.listingTitle)}. Meet ${where}, then tap <b>I received it</b> on the order to release the payment. If it was never handed over, report it instead — you are refunded in full. If you don't confirm or report a non-delivery within 5 days of the seller accepting, payment is released to the seller automatically.`,
      rows: buyerRows,
      cta: { label: 'View order', url },
      preheader: `Seller contact details for ${d.listingTitle}`,
    });
    await this.send(
      d.buyer.email,
      'Seller contact details — ' + d.listingTitle,
      buyerHtml,
    );
    await this.sendSms(
      d.buyer.phone,
      `ALL Outdoor: ${sellerName}${d.seller.phone ? ' - ' + d.seller.phone : ''}${d.seller.email ? ' - ' + d.seller.email : ''}. Meet for ${truncate(d.listingTitle, 26)}; confirm after: ${txUrl}`,
      `pa-buyer-${d.transactionId}`,
      {
      },
    );
    await this.persistByEmail(d.buyer.email, {
      category: 'BUYER',
      type: 'private_arrange_handover',
      title: 'Seller accepted - arrange the handover',
      body: `Meet ${sellerName}${d.seller.phone ? ' (' + d.seller.phone + ')' : ''} for ${d.listingTitle}. Tap "I received it" after the handover.`,
      url,
      iconKey: 'transaction',
      linkedType: 'transaction',
      linkedId: d.transactionId,
      dismissible: false,
    });

    // The SELLER's copy of this event is privateArrangeSellerHandover() — it
    // carries the buyer's contact details AND the one-tap handover link. Do not
    // add a second seller email/SMS here: on 2026-11-24 one accept produced two
    // seller emails, which is exactly the clutter that buries the action.
  }

  // ---------------------------------------------------------------
  // Q&A — buyer asked a product question that needs a seller reply
  // (i.e. neither moderation nor the auto-answer dedup resolved it).
  // Fire-and-forget; never blocks the buyer's submit. SMS keeps the
  // body short so the seller can answer from their phone via the
  // dashboard link.
  // ---------------------------------------------------------------
  async listingQuestionForSeller(d: {
    sellerEmail: string;
    sellerName: string;
    sellerPhone?: string | null;
    listingTitle: string;
    listingId: string;
    question: string;
  }) {
    const url = `${this.appUrl}/dashboard?tab=questions`;
    const html = this.email({
      status: { tone: 'pending', label: 'New question' },
      headline: 'Buyer has a question',
      body: `Hi ${b(d.sellerName)}, someone is asking about your listing ${b(d.listingTitle)}: ${b(d.question)}<br><br>Answer it from your dashboard. Quick replies keep the listing fresh — future buyers will see your answer too.`,
      cta: { label: 'Answer in dashboard', url },
      preheader: `New question on ${d.listingTitle}`,
    });
    await this.send(
      d.sellerEmail,
      'Question on your listing — ' + d.listingTitle,
      html,
    );
    await this.sendSms(
      d.sellerPhone,
      `ALL Outdoor: New question on ${truncate(d.listingTitle, 30)}. Reply: ${url}`,
      `listing-question-${d.listingId}`,
    );
  }

  // ---------------------------------------------------------------
  // Private listing inquiry ("Contact seller") — a buyer asked about a
  // listing, or the seller replied. In-app + email, never SMS: same
  // high-frequency / low-stakes posture as transaction messages.
  // ---------------------------------------------------------------
  async listingInquiryMessage(d: {
    recipientEmail: string;
    recipientName: string;
    listingTitle: string;
    inquiryId: string;
    senderIsBuyer: boolean;
    /** Short, already-stripped message text for the body. */
    preview: string;
  }) {
    const sender = d.senderIsBuyer ? 'Buyer' : 'Seller';
    const threadUrl = `/messages?inquiry=${encodeURIComponent(d.inquiryId)}#inquiries`;
    await this.persistByEmail(d.recipientEmail, {
      category: d.senderIsBuyer ? 'SELLER' : 'BUYER',
      type: 'listing_inquiry_message',
      title: 'New message about a listing',
      body: `${sender} sent you a message about ${d.listingTitle}.`,
      url: threadUrl,
      iconKey: 'sold',
      linkedType: 'listing_inquiry',
      linkedId: d.inquiryId,
      dismissible: true,
      // Message traffic is high-frequency, but a silent inbox is worse than
      // a replace-in-place OS notification. The thread id tags the push so a
      // second message replaces the first instead of stacking.
      forcePush: true,
    });

    const html = this.email({
      status: { tone: 'pending', label: 'New message' },
      headline: d.senderIsBuyer
        ? 'A buyer asked about your listing'
        : 'The seller replied',
      body: `Hi ${b(d.recipientName)}, ${b(sender)} messaged you about ${b(
        d.listingTitle,
      )}:<br><br><i>${b(d.preview)}</i><br><br>Open the conversation in your messages — keep it on ALL Outdoor.`,
      cta: {
        label: 'Open the conversation',
        url: `${this.appUrl}${threadUrl}`,
      },
      preheader: `New ${sender.toLowerCase()} message about ${d.listingTitle}`,
    });
    await this.send(
      d.recipientEmail,
      `New message about ${d.listingTitle}`,
      html,
    );
  }

  // KYC (VerifyNow) — required / approved / rejected
  // ---------------------------------------------------------------
  // Seller's first buyer just kicked off a purchase. Until they verify
  // via VerifyNow, their payout is held. We do NOT block the buyer's
  // checkout — only the seller's payout side is gated.
  async sellerKycRequired(sellerEmail: string, sellerName: string) {
    const url = `${this.appUrl}/kyc/verify`;
    const html = this.email({
      status: { tone: 'pending', label: 'Action needed' },
      headline: 'Verify your identity to release your payout',
      body: `Hi ${b(sellerName)}, congratulations — your first sale is on its way. Before we can release the funds, we need to verify your identity. This is a quick two-step process: first, confirm your SA ID number (we cross-check it against Home Affairs); second, take a quick selfie so we can match it to your ID photo. The whole thing takes about a minute. Also make sure your banking details and delivery address are saved in your profile — we need them to pay you. Your buyer's payment is safely held until you're done.`,
      cta: { label: 'Verify identity now', url },
      preheader: 'Verify your identity to release your payout',
    });
    await this.send(sellerEmail, 'Action needed: verify your identity', html);
  }

  // Verification succeeded — pending payout can now move forward.
  async sellerKycApproved(sellerEmail: string, sellerName: string) {
    // ⚠️ THIS DOES NOT ASK ABOUT KEEPING THEIR ID, AND IT DID FOR ABOUT AN
    // HOUR. Operator, 2026-08-23: "Remove this from all other forms of
    // communication and just prompt the user straight after KYC submission."
    //
    // The reasoning is better than what it replaced. Approval can land days
    // after the upload, by which time the question is about a document they
    // have stopped thinking about — and it never lands at all for somebody
    // whose verification fails, even though we are holding their ID either
    // way. The ask belongs at the moment they hand it over, on screen, once.
    // See the consent window on the KYC page.
    const html = this.email({
      status: { tone: 'success', label: 'Verified' },
      headline: 'Identity verified',
      body: `Hi ${b(sellerName)}, your identity has been verified. Your pending sale can now proceed — pack and dispatch as soon as you're ready.`,
      cta: { label: 'Go to dashboard', url: `${this.appUrl}/dashboard` },
      preheader: 'Your identity has been verified',
    });
    await this.send(sellerEmail, 'Identity verified — ALL Outdoor', html);
  }

  // Face-match failed — link them back so they can retry with better
  // lighting. After 3 fails an admin alert is raised separately.
  async sellerKycRejected(
    sellerEmail: string,
    sellerName: string,
    reason: string,
    attempt: number = 1,
  ) {
    const url = `${this.appUrl}/kyc/verify`;
    const html = this.email({
      status: { tone: 'error', label: 'Not approved' },
      headline: "Identity verification didn't pass",
      body: `Hi ${b(sellerName)}, ${b(reason)}<br><br>Try again from your account — better lighting and a clear, full-face selfie usually does the trick.`,
      cta: { label: 'Try again', url },
      preheader: "Identity verification didn't pass — try again",
    });
    await this.send(sellerEmail, 'Identity verification — try again', html);
  }

  // ---------------------------------------------------------------
  // Public broadcast hooks — the admin broadcast page uses these to
  // send a one-off email or SMS to an arbitrary address. Same
  // fail-open semantics as the private helpers, but exposed so other
  // services (admin comms) can use them without re-implementing the
  // Resend / SMSPortal client wiring.
  // ---------------------------------------------------------------
  /**
   * One-time contractual notice to a current Marketplace seller about the
   * seller-paid Success Fee. The notification row is the idempotency marker:
   * re-running the send skips that seller instead of mailing them twice.
   */
  async sellerSuccessFeeChangeNotice(d: {
    userId: string;
    email: string;
    firstName?: string | null;
    effectiveDateIso: string;
  }): Promise<boolean> {
    const noticeKey = `success-fee-change-${d.effectiveDateIso.slice(0, 10)}`;
    const already = await this.prisma.notification.findFirst({
      where: { userId: d.userId, type: 'success_fee_change', linkedId: noticeKey },
      select: { id: true },
    });
    if (already) return false;

    const when = new Date(d.effectiveDateIso);
    const dateLabel = new Intl.DateTimeFormat('en-ZA', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'Africa/Johannesburg',
    }).format(when);
    const feesUrl = `${this.appUrl}/fees`;
    const greeting = d.firstName?.trim() ? `Hi ${b(d.firstName.trim())},` : 'Hi,';
    const html = this.email({
      status: { tone: 'pending', label: 'Marketplace fee update' },
      headline: 'Marketplace fee change — effective today',
      body:
        `${greeting}<br><br>` +
        `According to the email notice sent 14 days ago, the Marketplace fee changes take effect today, ${b(dateLabel)}.<br><br>` +
        'Our fees have been lowered and adjusted. The fee now falls to the seller instead of the buyer and is called the <strong>Success Fee</strong>.<br><br>' +
        '• Listings remain free.<br>' +
        '• The Success Fee is calculated on the item price only and deducted from your payout when your item sells.<br>' +
        '• Your existing listings are included automatically. No relist or edit is needed.<br>' +
        '• The revised category rates are available on our Fees page.<br><br>' +
        'Thank you for selling with ALL Outdoor.',
      cta: { label: 'View Fees', url: feesUrl },
      preheader: `Marketplace fee change effective ${dateLabel}`,
    });
    // Contractual fee-change notice: not optional marketing. Still persist the
    // inbox row so a member who muted optional email receives the notice there.
    await this.send(d.email, 'Marketplace fee change — effective today', html, undefined, {
      bypassPreferences: true,
    });
    await this.persist({
      userId: d.userId,
      category: 'ACCOUNT',
      type: 'success_fee_change',
      title: 'Marketplace fee change — effective today',
      body: `Our fees have been lowered and adjusted. The Success Fee now falls to the seller instead of the buyer.`,
      url: '/fees',
      iconKey: 'broadcast',
      linkedType: 'success_fee_change',
      linkedId: noticeKey,
      dismissible: true,
    });
    return true;
  }

  async sendBroadcastEmail(to: string, subject: string, html: string) {
    return this.send(to, subject, html);
  }

  async sendBroadcastSms(to: string, message: string, reference: string) {
    return this.sendSms(to, message, reference);
  }

  // ---------------------------------------------------------------
  // Authentication email — password reset and nothing else yet.
  //
  // ⚠️ DELIBERATELY NOT send(). Two reasons, and both are the kind of bug
  // that only shows up as a support ticket:
  //
  //   1. send() is MUTED by notifyEmailEnabled. A member who turned marketing
  //      email off would silently never receive their password-reset link, and
  //      the only symptom is somebody insisting the email never arrived.
  //   2. send() swallows failure into the outbox and returns void, so the
  //      caller cannot tell. A reset link that will be delivered in ten
  //      minutes is not a reset link; the member must be told now.
  //
  // It still parks a genuine send failure in the outbox — losing the mail
  // helps nobody — but it THROWS as well, so the endpoint can say so.
  // ---------------------------------------------------------------
  async sendAuthEmail(to: string, subject: string, html: string) {
    if (!this.resend) {
      throw new Error('RESEND_API_KEY is not set — cannot send auth email');
    }
    try {
      const { data, error } = await this.resend.emails.send({
        from: FROM,
        to,
        subject,
        html,
      });
      // The Resend SDK reports API failures in `error` rather than throwing.
      // Ignoring it logged "sent" for mail that never left the account.
      if (error) {
        throw new Error(error.message || 'Resend rejected the email');
      }
      this.logger.debug(
        `Auth email sent → ${to} "${subject}" (id ${data?.id ?? 'unknown'})`,
      );
    } catch (err) {
      this.logger.error(
        `Auth email FAILED → ${to} "${subject}": ${(err as Error).message}`,
      );
      await this.prisma.emailOutbox
        .create({
          data: {
            toAddress: to,
            subject,
            html,
            attempts: 1,
            nextAttemptAt: new Date(Date.now() + 60_000),
            lastError: (err as Error).message.slice(0, 500),
          },
        })
        .catch(() => undefined);
      throw err;
    }
  }

  /**
   * The sign-up email verification code.
   *
   * ⚠️ NO CTA, ON PURPOSE. There is no link to click — the member types the
   * code into the tab they are already on. A button here would open a second
   * tab with no code in it, which is the commonest way a verification email
   * gets someone stuck.
   *
   * ⚠️ AND NO NAME. This email is sent before the address is proved to belong
   * to the person reading it, so it must not disclose whose account it is.
   * Everything else we send is addressed; this one deliberately is not.
   *
   * Goes through sendAuthEmail rather than send(): a member who turned
   * marketing email off must still be able to finish signing up, and a
   * failure has to surface now rather than in the outbox ten minutes later.
   */
  async emailVerificationCode(d: {
    email: string;
    code: string;
    minutes: number;
  }) {
    const html = this.email({
      headline: 'Confirm your email address',
      body:
        `Enter this code to finish creating your ALL Outdoor account. It ` +
        `expires in ${b(String(d.minutes))} minutes and can be used once.`,
      rows: [{ label: 'Your code', value: d.code }],
      footnote:
        'If you did not try to create an account, ignore this email — ' +
        'nothing has been set up and no further email will be sent.',
      preheader: `Your ALL Outdoor code is ${d.code}`,
    });
    await this.sendAuthEmail(d.email, 'Confirm your email address', html);
  }

  /** The password-reset link. One-time, short-lived, single CTA. */
  async passwordReset(d: { email: string; name?: string | null; url: string }) {
    const html = this.email({
      headline: 'Reset your password',
      body:
        `Hi ${b(d.name || 'there')}, somebody asked to reset the password on ` +
        `this account. If that was you, use the button below. The link works ` +
        `once and expires in 60 minutes.`,
      cta: { label: 'Choose a new password', url: d.url },
      footnote:
        'If you did not ask for this, you can ignore this email — your ' +
        'password has not changed.',
      preheader: 'Reset your ALL Outdoor password',
    });
    await this.sendAuthEmail(d.email, 'Reset your password', html);
  }

  /** Confirmation that a password actually changed. Not optional: this is
   *  how somebody finds out their account was taken over. */
  async passwordChanged(d: { email: string; name?: string | null }) {
    const html = this.email({
      status: { tone: 'success', label: 'Password changed' },
      headline: 'Your password was changed',
      body:
        `Hi ${b(d.name || 'there')}, the password on your ALL Outdoor account ` +
        `was just changed, and every other signed-in device was signed out.`,
      footnote:
        `If this was not you, contact ${SUPPORT_EMAIL} immediately.`,
      preheader: 'Your ALL Outdoor password was changed',
    });
    await this.sendAuthEmail(d.email, 'Your password was changed', html).catch(
      () => undefined,
    );
  }

  // Seller: a buyer rated one of their sales. 1–2★ gets the phone buzz
  // (forcePush) so the seller can reply quickly; 3–5★ stays inbox/email.
  async ratingReceived(d: {
    email: string;
    name: string;
    buyerUsername: string;
    stars: number;
    comment: string | null;
    sellerUserId: string;
  }) {
    const starsLabel = `${d.stars}★`;
    await this.persist({
      userId: d.sellerUserId,
      category: 'SELLER',
      type: 'rating_received',
      title: `New ${starsLabel} review`,
      body: `${d.buyerUsername} rated a purchase ${starsLabel}${d.comment ? ` — “${truncate(d.comment, 80)}”` : ''}`,
      url: '/dashboard',
      iconKey: 'offer',
      dismissible: true,
      forcePush: d.stars <= 2,
    });
    const html = this.email({
      status: {
        tone: d.stars >= 4 ? 'success' : 'pending',
        label: `${starsLabel} review`,
      },
      headline: `You received a ${starsLabel} review`,
      body: `Hi ${b(d.name)}, ${b(d.buyerUsername)} rated a recent purchase ${b(starsLabel)}.${d.comment ? ` They wrote: “${b(truncate(d.comment, 200))}”` : ''} You can post one public reply from your dashboard — a composed response to any review builds more trust than a perfect score.`,
      cta: { label: 'View & reply', url: `${this.appUrl}/dashboard` },
      preheader: `${d.buyerUsername} left a ${starsLabel} review`,
    });
    await this.send(d.email, `New ${starsLabel} review from ${d.buyerUsername}`, html);
  }

  // Buyer: the seller replied to the review they left.
  //
  // ⚠️ THE BUYER HAD NO WAY TO KNOW. The reply is public on the seller's page,
  // but the person who wrote the review was never told it had been answered, so
  // a thoughtful response could sit unseen forever. Fire-and-forget like every
  // other rail; the reply is already saved before this runs.
  async ratingReplied(d: {
    email: string;
    name: string;
    sellerUsername: string;
    stars: number;
    response: string;
    sellerId: string;
  }) {
    const starsLabel = `${d.stars}★`;
    const profileUrl = `/sellers/${d.sellerId}`;
    /**
     * ⚠️ persistByEmail, NOT persist. The reply path knows the buyer's address
     * (it is on the rating's rater row) but not their inbox user id; the helper
     * exists for exactly this and no-ops for an address with no account.
     */
    await this.persistByEmail(d.email, {
      category: 'BUYER',
      type: 'rating_reply',
      title: 'Seller replied to your review',
      body: `${d.sellerUsername} replied to your ${starsLabel} review — “${truncate(d.response, 80)}”`,
      url: profileUrl,
      iconKey: 'offer',
      dismissible: true,
    });
    const html = this.email({
      status: { tone: 'success', label: 'Seller replied' },
      headline: `${d.sellerUsername} replied to your review`,
      body: `Hi ${b(d.name)}, ${b(d.sellerUsername)} replied to the ${b(starsLabel)} review you left: “${b(truncate(d.response, 200))}” The reply is public under your review on their seller page.`,
      cta: { label: 'View the reply', url: `${this.appUrl}${profileUrl}` },
      preheader: `${d.sellerUsername} replied to your ${starsLabel} review`,
    });
    await this.send(
      d.email,
      `${d.sellerUsername} replied to your review`,
      html,
    );
  }

  // ---------------------------------------------------------------
  // Operator: a member reported a bug / issue from the site.
  //
  // Goes ONLY to the support mailbox — this is a one-way operator notice,
  // there is no member-facing email and no inbox row (operator decision,
  // 2026-10-13: "forget the admin alert"). The screenshot is attached when
  // the member uploaded one. Fails open like every other rail: a Resend
  // error is logged and swallowed, never thrown back at the member.
  // ---------------------------------------------------------------
  async bugReport(d: BugReportDetails): Promise<void> {
    const isSuggestion = d.kind === 'SUGGESTION';
    const kindTitle = isSuggestion ? 'Suggestion' : 'Bug report';
    const kindLower = isSuggestion ? 'suggestion' : 'bug report';
    const who = d.reporterUsername
      ? `@${d.reporterUsername}`
      : (d.reporterId ?? 'Guest (signed out)');
    const activity = (d.activity ?? '').trim();
    const html = this.email({
      status: { tone: 'pending', label: kindTitle },
      headline: isSuggestion ? 'New suggestion' : 'New bug report',
      body:
        `${d.reporterId ? 'A member' : 'A signed-out visitor'} ${
          isSuggestion ? 'shared a suggestion' : 'reported a problem'
        } under ${b(d.category)}.<br><br><strong>What they said:</strong><br>${escapeHtml(
          d.description,
        ).replace(/\n/g, '<br>')}` +
        (activity
          ? `<br><br><strong>Their recent motivation activity</strong> (oldest first)<br><pre style="font-size:12px;line-height:1.5;white-space:pre-wrap;background:#f4f4f5;padding:10px;border-radius:6px;margin:0">${escapeHtml(
              activity,
            )}</pre>`
          : ''),
      rows: [
        { label: 'Category', value: d.category },
        // ⚠️ THE HANDLE IS THE LOOKUP KEY. Support is given @name, not a cuid:
        // it is what the member knows, what the admin people search takes, and
        // what the activity log is indexed by.
        { label: 'Member', value: who },
        { label: 'User id', value: d.reporterId ?? '—' },
        { label: 'Email', value: d.reporterEmail ?? '—' },
        { label: 'Motivation', value: d.motivationRef ?? '—' },
        // The operator's own way into the log. Sign-in required; the page takes
        // the reference straight from the query string.
        ...(d.motivationRef
          ? [
              {
                label: 'Timeline',
                value: `${this.appUrl}/admin/operate/motivations?ref=${encodeURIComponent(d.motivationRef)}`,
              },
            ]
          : []),
        { label: 'Page', value: d.url ?? '—' },
        { label: 'Received', value: new Date().toISOString() },
        { label: 'Screenshot', value: d.screenshot ? 'Attached' : 'None' },
      ],
      preheader: `${kindTitle} — ${d.category}${d.reporterUsername ? ` from @${d.reporterUsername}` : ''}`,
    });

    if (!this.resend) return;
    try {
      await this.resend.emails.send({
        from: FROM,
        to: SUPPORT_EMAIL,
        subject: `${kindTitle} — ${d.category}${
          d.reporterUsername ? ` (@${d.reporterUsername})` : ''
        }`,
        html,
        ...(d.screenshot
          ? {
              attachments: [
                {
                  filename: d.screenshot.filename,
                  content: d.screenshot.buffer.toString('base64'),
                },
              ],
            }
          : {}),
      });
      this.logger.debug(
        `${kindTitle} emailed → ${SUPPORT_EMAIL} (category=${d.category}, screenshot=${Boolean(d.screenshot)})`,
      );
    } catch (err) {
      this.logger.error(
        `${kindLower}: Resend send failed: ${(err as Error).message}`,
      );
    }
  }

  /**
   * The automatic ticket for a motivation that could not be written.
   *
   * ⚠️ INTERNAL ONLY. The member already gets the "something went wrong on our
   * side" message; this email goes to support with the error and the exact
   * activity timeline, so the failure can be diagnosed before the member has
   * to explain it. Nothing here is shown to the applicant.
   */
  async motivationFailureTicket(
    d: MotivationFailureTicketDetails,
  ): Promise<void> {
    const html = this.email({
      status: { tone: 'error', label: 'Motivation failed' },
      headline: `Motivation ${d.referenceNumber} failed`,
      body:
        `A generation run for ${b(d.referenceNumber)} failed. ` +
        `The applicant has NOT been told and there is nothing for them to do: ` +
        `the application stays in progress and is rebuilt automatically. ` +
        `No success message reaches them until a rebuild passes.` +
        `<br><br><strong>Error</strong><br><pre style="font-size:12px;line-height:1.5;white-space:pre-wrap;background:#f4f4f5;padding:10px;border-radius:6px;margin:0">${escapeHtml(
          d.error,
        )}</pre>` +
        `<br><br><strong>Activity</strong> (oldest first)<br><pre style="font-size:12px;line-height:1.5;white-space:pre-wrap;background:#f4f4f5;padding:10px;border-radius:6px;margin:0">${escapeHtml(
          d.activity,
        )}</pre>`,
      rows: [
        { label: 'Reference', value: d.referenceNumber },
        {
          label: 'Timeline',
          value: `${this.appUrl}/admin/operate/motivations?ref=${encodeURIComponent(d.referenceNumber)}`,
        },
        { label: 'Member', value: d.username ? `@${d.username}` : 'unknown' },
        { label: 'Email', value: d.email ?? '—' },
        {
          label: 'Paid',
          value: d.paidCents > 0 ? `Yes (R${d.paidCents / 100})` : 'No',
        },
        { label: 'Motivation id', value: d.motivationId },
        { label: 'When', value: new Date().toISOString() },
      ],
      preheader: `Ticket — ${d.referenceNumber} could not be written`,
    });

    if (!this.resend) return;
    try {
      await this.resend.emails.send({
        from: FROM,
        to: SUPPORT_EMAIL,
        subject: `Ticket — motivation ${d.referenceNumber} failed to write`,
        html,
      });
      this.logger.debug(
        `Motivation failure ticket emailed → ${SUPPORT_EMAIL} (${d.referenceNumber})`,
      );
    } catch (err) {
      this.logger.error(
        `motivationFailureTicket: Resend send failed: ${(err as Error).message}`,
      );
    }
  }

  /**
   * Print and Deliver — the desk's copy.
   *
   * ⚠️ THE PDF IS THE ATTACHMENT, THE DETAILS ARE THE BODY. The operator has to
   * print, bind and hand the parcel to Bob Go, so the address and phone must be
   * readable without opening the dashboard. The customer's ID number is inside
   * the PDF and deliberately not repeated here.
   */
  async motivationPrintOrderForOperator(
    d: {
      email: string;
      printReference: string;
      motivationReference: string;
      outputMode: string;
      username: string | null;
      customerName: string;
      customerEmail: string;
      customerPhone: string;
      address: {
        streetAddress: string;
        address2?: string;
        suburb: string;
        city: string;
        postalCode: string;
        province: string;
      };
      printFeeCents: number;
      shippingCents: number;
      totalCents: number;
      serviceName: string | null;
      bookingToken: string;
    },
    pdf: Buffer,
  ): Promise<void> {
    const bookingUrl = `${this.appUrl}/licence-centre/print/book/${encodeURIComponent(
      d.bookingToken,
    )}`;
    const address = [
      d.address.streetAddress,
      d.address.address2,
      d.address.suburb,
      d.address.city,
      d.address.postalCode,
      d.address.province,
    ]
      .filter((part) => Boolean(part && String(part).trim()))
      .join(', ');
    const html = this.email({
      status: { tone: 'pending', label: 'Print & deliver' },
      headline: `Print ${d.motivationReference} and book the collection`,
      body:
        `A member paid for a printed copy of ${b(d.motivationReference)}. ` +
        `The PDF is attached. Print and bind it, put it in an A4 envelope, then ` +
        `press <strong>Book Bob Go collection</strong> — the booking is made the ` +
        `moment that page opens, no sign-in needed.` +
        `<br><br><strong>Deliver to</strong><br>${b(address)}` +
        `<br><br>Courier will collect from 36 Sterappel Crescent, Langeberg Glen, Kraaifontein, 7570.`,
      rows: [
        { label: 'Print reference', value: d.printReference },
        { label: 'Motivation', value: d.motivationReference },
        { label: 'Product', value: d.outputMode === 'PRINT_READY' ? 'Print-ready pack' : 'Motivation only' },
        { label: 'Member', value: d.username ? `@${d.username}` : '—' },
        { label: 'Name', value: d.customerName },
        { label: 'Email', value: d.customerEmail },
        { label: 'Phone', value: d.customerPhone },
        { label: 'Address', value: address },
        { label: 'Print fee', value: formatRand(d.printFeeCents) },
        { label: 'Delivery', value: `${formatRand(d.shippingCents)}${d.serviceName ? ` · ${d.serviceName}` : ''}` },
        { label: 'Add-on total', value: formatRand(d.totalCents) },
      ],
      cta: { label: 'Book Bob Go collection', url: bookingUrl },
      footnote:
        'Opening the link books the collection once. A second open shows the existing waybill and never books a second shipment.',
      preheader: `Print ${d.motivationReference} — ${d.customerName}`,
    });
    await this.send(
      d.email,
      `Print & deliver: ${d.motivationReference} — ${d.customerName}`,
      html,
      [{ filename: `${d.motivationReference}-print.pdf`, content: pdf }],
    );
  }

  /** Print and Deliver — the buyer's "it is on its way" notice. */
  async motivationPrintBookedBuyer(d: {
    email: string;
    name: string;
    phone: string;
    printReference: string;
    trackingReference: string;
    serviceName: string | null;
    address: {
      streetAddress: string;
      address2?: string;
      suburb: string;
      city: string;
      postalCode: string;
      province: string;
    };
  }): Promise<void> {
    const address = [
      d.address.streetAddress,
      d.address.address2,
      d.address.suburb,
      d.address.city,
      d.address.postalCode,
      d.address.province,
    ]
      .filter((part) => Boolean(part && String(part).trim()))
      .join(', ');
    const html = this.email({
      status: { tone: 'success', label: 'On its way' },
      headline: 'Your printed motivation is on its way',
      body:
        `Hi ${b(d.name)}, your printed and bound copy has been collected by the courier. ` +
        `Your digital copy stays in your account — you can download it at any time.`,
      rows: [
        { label: 'Print reference', value: d.printReference },
        { label: 'Waybill / tracking', value: d.trackingReference },
        ...(d.serviceName ? [{ label: 'Courier', value: d.serviceName }] : []),
        { label: 'Delivering to', value: address },
      ],
      preheader: `Tracking ${d.trackingReference}`,
    });
    await this.send(
      d.email,
      `Your printed motivation is on its way — ${d.trackingReference}`,
      html,
    );
  }

  // ---------------------------------------------------------------
  // Internal send — always fails open
  // ---------------------------------------------------------------
  private async send(
    to: string,
    subject: string,
    html: string,
    attachments?: { filename: string; content: Buffer }[],
    opts?: { bypassPreferences?: boolean },
  ) {
    if (!this.resend) return;
    if (!opts?.bypassPreferences && (await this.emailMuted(to))) {
      this.logger.debug(`Email muted by preference → ${to} "${subject}"`);
      return;
    }
    try {
      const { error } = await this.resend.emails.send({
        from: FROM,
        to,
        subject,
        html,
        ...(attachments && attachments.length > 0 ? { attachments } : {}),
      });
      if (error) throw new Error(error.message || 'Resend rejected the email');
      this.logger.debug(`Email sent → ${to} "${subject}"`);
    } catch (err) {
      // Don't lose the email — park it in the outbox; the 10-min retry
      // cron re-attempts with backoff (max 5 tries, then admin alert).
      // The outbox stores HTML only, so an attachment cannot be replayed;
      // every attachment mail also carries a link to the document.
      if (attachments && attachments.length > 0) {
        this.logger.warn(
          `Attachment dropped for retry → ${to} "${subject}" (${attachments
            .map((a) => a.filename)
            .join(', ')})`,
        );
      }
      this.logger.error(
        `Email failed → ${to} "${subject}": ${(err as Error).message} — queued for retry`,
      );
      await this.prisma.emailOutbox
        .create({
          data: {
            toAddress: to,
            subject,
            html,
            attempts: 1,
            nextAttemptAt: new Date(Date.now() + 10 * 60_000),
            lastError: (err as Error).message.slice(0, 500),
          },
        })
        .catch((e) =>
          this.logger.error(
            `emailOutbox enqueue ALSO failed (email lost): ${(e as Error).message}`,
          ),
        );
    }
  }

  /**
   * Cron sweep — re-attempt parked emails. Success deletes the row;
   * failure backs off (attempts × 15 min); the 5th failure drops the row
   * with an AdminAlert so a hard-bouncing address can't retry forever.
   * Normally a no-op (the table should be empty).
   */
  async retryOutboxEmails(limit = 25): Promise<void> {
    if (!this.resend) return;
    const due = await this.prisma.emailOutbox.findMany({
      where: { nextAttemptAt: { lt: new Date() } },
      orderBy: { nextAttemptAt: 'asc' },
      take: limit,
    });
    for (const row of due) {
      try {
        await this.resend.emails.send({
          from: FROM,
          to: row.toAddress,
          subject: row.subject,
          html: row.html,
        });
        await this.prisma.emailOutbox.delete({ where: { id: row.id } });
        this.logger.log(
          `Outbox email delivered on retry ${row.attempts + 1} → ${row.toAddress} "${row.subject}"`,
        );
      } catch (err) {
        const message = (err as Error).message.slice(0, 500);
        if (row.attempts >= 4) {
          await this.prisma.emailOutbox
            .delete({ where: { id: row.id } })
            .catch(() => undefined);
          await this.prisma.adminAlert
            .create({
              data: {
                type: 'email-delivery-failed',
                referenceId: row.toAddress,
                context: `Email "${row.subject}" to ${row.toAddress} failed ${row.attempts + 1} times and was dropped. Last error: ${message}`,
              },
            })
            .catch(() => undefined);
          this.logger.error(
            `Outbox email DROPPED after ${row.attempts + 1} attempts → ${row.toAddress} "${row.subject}"`,
          );
        } else {
          await this.prisma.emailOutbox
            .update({
              where: { id: row.id },
              data: {
                attempts: { increment: 1 },
                nextAttemptAt: new Date(
                  Date.now() + (row.attempts + 1) * 15 * 60_000,
                ),
                lastError: message,
              },
            })
            .catch(() => undefined);
        }
      }
    }
  }

  /**
   * A licence motivation has finished generating — either it passed the
   * quality gate and is ready to read, or the gate held it back for more
   * detail.
   *
   * ⚠️ BOTH OUTCOMES NOTIFY, and that is most of the reason this exists.
   * Generation runs detached from the request (a measured run took five
   * minutes; nginx cuts an upstream at sixty seconds), so the applicant is
   * told it is being written and then hears nothing. A document the gate held
   * back is every bit as FINISHED from where they are standing; silence on
   * that branch is the worse failure, not the kinder one.
   *
   * ⚠️ A FAILED RUN IS NOT ONE OF THE OUTCOMES, BY OPERATOR RULING
   * (2026-11-21): "We never let the user know it failed. We fix it and let the
   * system regenerate the motivation and then we notify them it has been
   * processed and ready to download." A crash or a mechanical rejection
   * therefore requeues the row silently (see markFailedForRebuild) and the
   * applicant only ever hears the READY message, once a rebuild succeeds. There
   * is deliberately no 'failed' branch left to call.
   *
   * ⚠️ NOTHING HERE NAMES THE FIREARM, THE CALIBRE OR THE LICENCE SECTION.
   * Same rule as credentialExpiring below, and it binds every channel rather
   * than just the SMS: persist() fans out to a web push whose title and body
   * ARE the inbox row's, so an in-app row reading "your section 16 9mm
   * motivation" reaches the lock screen just as surely. The MO reference
   * identifies the document to the applicant and to support, and tells a
   * stranger standing nearby nothing at all about what is in somebody's house.
   *
   * ⚠️ "READY" MEANS WRITTEN, NEVER APPROVED. No channel may imply an outcome
   * at SAPS. The applicant checks the facts and submits it as their own — see
   * DISCLAIMER_TEXT in motivations.service.ts, which is what they signed.
   */
  async motivationFinished(d: {
    userId: string;
    email: string;
    phone: string | null;
    name: string;
    motivationId: string;
    referenceNumber: string;
    /** 'ready' = passed the gate. 'held' = NEEDS_MORE_INFO after the gate. */
    outcome: 'ready' | 'held';
  }) {
    // ⚠️ THE REBUILT WIZARD, NOT THE OLD PAGE — AND IT IS SAFE IN BOTH STATES.
    //
    // This notification is sent after every generation, so its link is the one
    // that outlives the cutover: every SMS and email already delivered carries
    // whatever path was hardcoded when it was sent, and none of them can be
    // recalled. Pointing it at the page we are retiring would mean every
    // member who generates from the new wizard is sent back to the old one.
    //
    // ⚠️ /licence-centre/[id] SINCE 2026-09-08. Both wizards were deleted in
    // Phase 4 and this used to build a /licence-services/[id] link, chosen
    // because it redirected correctly whichever way the build flag pointed.
    // The flag and both screens are gone; there is one review sheet.
    //
    // The old paths still 301 (see frontend/next.config.mjs), which is what
    // keeps the links already sitting in inboxes working — but a link we send
    // TODAY should not need a redirect to land.
    const path = `/licence-centre/${d.motivationId}`;
    const url = `${this.appUrl}${path}`;
    const ready = d.outcome === 'ready';

    const headline = ready
      ? 'Your document is ready'
      : 'Your document needs a bit more detail';

    await this.persist({
      userId: d.userId,
      category: 'ACCOUNT',
      type: ready ? 'motivation_ready' : 'motivation_needs_more_info',
      title: headline,
      body: ready
        ? `${d.referenceNumber} is written. Open it to read it through and download the pack.`
        : `${d.referenceNumber} is written, but we held it back — it needs more detail before it is ready to file. Open it to add what is missing.`,
      url: path,
      // The frontend icon set has no document glyph; 'account' is the
      // supported alias for the neutral account mark (notification-item.tsx).
      iconKey: 'account',
      // linkedType + linkedId give the push a stable tag, so the "ready"
      // message REPLACES the earlier "needs more detail" one on the same
      // document instead of stacking two contradictory rows on a lock screen.
      linkedType: 'motivation',
      linkedId: d.motivationId,
      // Dismissible because NOTHING calls resolveByEntity for a motivation —
      // a non-dismissible row here could never be cleared and would sit in the
      // inbox forever. forcePush buys the buzz back: this is the one event the
      // applicant is actively sitting and waiting for.
      dismissible: true,
      forcePush: true,
    });

    // ⚠️ ASCII ONLY — an em dash or a curly apostrophe drops the message out
    // of GSM-7 into UCS-2 and halves the segment to 70 characters. Both of
    // these clear 160 with a 25-character cuid in the URL.
    await this.sendSms(
      d.phone,
      ready
        ? `ALL Outdoor: your document ${d.referenceNumber} is ready. Read it and download the pack: ${url}`
        : `ALL Outdoor: your document ${d.referenceNumber} needs more detail before it is ready. Open it: ${url}`,
      // The outcome is in the reference so a regenerate is a distinct send
      // rather than something that looks like a duplicate of the first.
      `motivation-${d.outcome}-${d.motivationId}`,
      {
      },
    );

    const html = this.email({
      status: ready
        ? { tone: 'success', label: 'Ready' }
        : { tone: 'pending', label: 'More detail needed' },
      headline,
      body: ready
        ? `Hi ${b(d.name)}, ${b(d.referenceNumber)} is written and waiting for you. Read it through against your own papers before you sign it — you submit it as your own, so every fact in it has to be one you can stand behind. The pack is rebuilt each time you download it, so come back for another copy whenever you need one.`
        : // ⚠️ IT DOES NOT PROMISE QUESTIONS. A held-back document only queues a
          // follow-up when a field is actually EMPTY, and by then none can be
          // (prepareGeneration refuses to start with a required answer
          // missing) — so an applicant told "answer the questions" can arrive
          // to a page with none on it. Hence the last sentence: there is
          // always a way forward, even when nothing is being asked.
          `Hi ${b(d.name)}, ${b(d.referenceNumber)} is written, but our own quality check held it back rather than hand you something thin to file. Nothing is lost — open it, read the draft as it stands, and add detail wherever we have asked for it, then prepare it again. If there is nothing there to answer, reply to this email or write to ${SUPPORT_EMAIL} and a person will look at it.`,
      cta: {
        label: ready ? 'Read your document' : 'Open your document',
        url,
      },
      preheader: ready
        ? `${d.referenceNumber} is ready to read and download`
        : `${d.referenceNumber} needs a bit more detail`,
    });
    await this.send(d.email, `${headline} — ${d.referenceNumber}`, html);
  }

  /**
   * The Jev-backed document engine is back.
   *
   * One email per user per outage, however many attempts they made. The link
   * goes to the application when there is one; otherwise to the licence
   * centre, where the member can re-upload.
   */
  async documentEngineResumed(d: {
    userId: string;
    email: string;
    name: string;
    items: { motivationId: string | null; action: string }[];
  }): Promise<void> {
    const ids = [
      ...new Set(
        d.items
          .map((item) => item.motivationId)
          .filter((id): id is string => Boolean(id)),
      ),
    ];
    const path =
      ids.length === 1 ? `/licence-centre/${ids[0]}` : '/licence-centre';
    const url = `${this.appUrl}${path}`;
    const uploads = d.items.some((item) => item.action !== 'GENERATE');
    const generations = d.items.some((item) => item.action === 'GENERATE');

    const what = [
      uploads ? 'upload your documents again' : '',
      generations ? 'continue preparing your motivation' : '',
    ]
      .filter(Boolean)
      .join(' and ');

    const headline = 'Document preparation is available again';
    await this.persist({
      userId: d.userId,
      category: 'ACCOUNT',
      type: 'document_engine_resumed',
      title: headline,
      body: `The document engine is back. You can ${what}.`,
      url: path,
      iconKey: 'account',
      dismissible: true,
    });

    const html = this.email({
      status: { tone: 'success', label: 'Available again' },
      headline,
      body: `Hi ${b(d.name)}, the document engine is working again. You can ${b(
        what,
      )}. Nothing you already entered was lost.`,
      cta: { label: 'Continue', url },
      preheader: 'You can continue with your firearm motivation',
    });
    await this.send(d.email, `${headline} — ALL Outdoor`, html);
  }

  // Wrap SmsService so each shipping-notification call site doesn't
  // have to repeat the null-check + try/catch. Always fails open —
  // SMS hiccups must never block the rest of the order flow. Skips
  // entirely when `to` is missing (user without a phone) so we don't
  // burn SMSPortal credits on no-ops.
  /**
   * A document in the member's Licence Centre is coming up for renewal.
   *
   * âš–️ WE REMIND; WE NEVER ENSURE. No "we'll make sure you never miss a
   * renewal" — that is an outcome promise, and the responsibility to renew is
   * the member's in law. Every channel says the document as printed governs.
   *
   * ⚠️ THE SMS NEVER SAYS "FIREARM". An SMS preview lands on a lock screen in
   * front of whoever is standing nearby; "a document in your Document Centre"
   * carries the same urgency and tells a stranger nothing about what is in
   * somebody's house.
   *
   * PRICING MODEL C: the in-app notification is free for everyone — it is
   * where the upgrade lands, at the moment the deadline is actually felt. SMS
   * and email are AO Pro.
   */
  async credentialExpiring(d: {
    userId: string;
    phone: string | null;
    name: string;
    email: string;
    credentialId: string;
    title: string;
    expiresOn: Date;
    daysLeft: number;
    stage: 'T180' | 'T120' | 'T100' | 'T30' | 'D0';
    smsEnabled: boolean;
    emailEnabled: boolean;
    /**
     * "Renew the competency with it, on a SAPS 517(g)."
     *
     * ⚠️ SET ON A MINORITY OF REMINDERS, AND IT IS THE MOST VALUABLE SENTENCE
     * IN ANY OF THEM. A competency has no life of its own — it runs to the
     * latest licence in its firearm category — so when the licence expiring is
     * the LAST one in that category, a second form is due on the same visit or
     * the competency behind the licence lapses too. Worked out by the sweep
     * (licence-centre-reminders.service.ts) from the member's own portfolio;
     * null whenever we are not sure of both halves. Never invent one here.
     */
    competencyNote?: string | null;
  }) {
    // ⚠️ THE MEMBER-FACING PATH, WHICH IS NOW /documents. The backend
    // prefix is unchanged; only what a person clicks moved.
    //
    // ⚠️ AND IT CARRIES THE CREDENTIAL, NOT JUST THE CENTRE. The Centre opens
    // folded and selects its first row, so a bare `/documents` sent the member
    // to the list beside the document this reminder is about — "Tap to act" did
    // not open the thing that needs attention. `?doc=` is read by the page;
    // see deepLinkedDocument in the frontend.
    const docPath = `/documents?doc=${encodeURIComponent(d.credentialId)}`;
    const url = `${this.appUrl}${docPath}`;
    const on = d.expiresOn.toISOString().slice(0, 10);
    const gone = d.stage === 'D0';
    // The last two stages and the expiry itself are the ones worth a push and
    // a badge that does not clear itself.
    const actionable = d.stage === 'T100' || d.stage === 'T30' || gone;

    const headline = gone
      ? 'A document in your Document Centre has expired'
      : 'A document in your Document Centre is expiring';

    await this.persist({
      userId: d.userId,
      category: 'ACCOUNT',
      type: gone ? 'licence_centre_expired' : `licence_centre_expiry_${d.stage.replace(/^T/, '')}`,
      title: headline,
      body:
        (gone
          ? `${d.title} expired on ${on}. The document as printed always governs.`
          : `${d.title} expires on ${on} — ${d.daysLeft} days away. Start the renewal well before then.`) +
        // The 517(g) advice rides on every channel, because the visit to the
        // DFO is one visit and the second form has to be in the same hand.
        (d.competencyNote ? ` ${d.competencyNote}` : ''),
      url: docPath,
      iconKey: 'kyc',
      // linkedType + linkedId give the push a stable tag, so a later stage
      // REPLACES the earlier notification instead of stacking on it.
      linkedType: 'credential',
      linkedId: d.credentialId,
      dismissible: !actionable,
    });

    if (d.smsEnabled) {
      // ⚠️ ASCII ONLY, AND SHORT. An em dash or a curly apostrophe drops the
      // message out of GSM-7 into UCS-2 and halves the segment to 70
      // characters. The 517(g) clause is written as its own short ASCII
      // sentence rather than pasting `competencyNote` in, which is written for
      // a screen and carries an em dash of its own.
      const also = d.competencyNote
        ? ' Renew your competency with it (SAPS 517g).'
        : '';
      await this.sendSms(
        d.phone,
        gone
          ? `ALL Outdoor: a document in your Document Centre has expired.${also} Check it: ${url}`
          : `ALL Outdoor: a document in your Document Centre expires in ${d.daysLeft} days.${also} Check it: ${url}`,
        `lc-expiry-${d.credentialId}-${d.stage}`,
      );
    }

    if (d.emailEnabled) {
      // ⚠️ b() escapes. d.title is member-typed and body is raw HTML.
      const html = this.email({
        status: {
          tone: gone ? 'error' : 'pending',
          label: gone ? 'Expired' : 'Renewal due',
        },
        headline,
        // ⚠️ b() escapes, and `competencyNote` is OURS — written in this repo,
        // never member-typed — so it is not run through it. It is still put in
        // its own paragraph rather than concatenated into the sentence above:
        // it is an instruction about a second form, and burying it mid-sentence
        // beside a date is how it gets skimmed past.
        body:
          `Hi ${b(d.name)}, ${b(d.title)} ${gone ? 'expired on' : 'expires on'} ${b(on)}. We remind you; we cannot renew it for you, and the document as printed always governs. If this date is wrong, correct it in your Document Centre.` +
          (d.competencyNote ? `<br><br>${d.competencyNote}` : ''),
        cta: { label: 'Open Document Centre', url },
        preheader: `${d.title}: ${gone ? 'expired' : 'expiring soon'}`,
      });
      await this.send(d.email, headline, html);
    }
  }

  // ---------------------------------------------------------------
  // "Is your proof of address still valid?"
  //
  // ⚠️ NOT AN EXPIRY. A proof of address is judged on the date PRINTED on it
  // against the three months a DFO accepts. The old sweep read a payment due
  // date or a statement period end and told the member their proof of address
  // would expire — this asks the only useful question instead.
  //
  // ⚠️ THE SMS NEVER NAMES THE DOCUMENT. A lock screen is read by whoever is
  // standing nearby; "a document in your Document Centre" says enough.
  // ---------------------------------------------------------------
  async credentialStillValid(d: {
    userId: string;
    phone: string | null;
    name: string;
    email: string;
    credentialId: string;
    title: string;
    issuedOn: Date;
    daysOld: number;
    daysLeft: number;
    smsEnabled: boolean;
    emailEnabled: boolean;
  }) {
    const docPath = `/documents?doc=${encodeURIComponent(d.credentialId)}`;
    const url = `${this.appUrl}${docPath}`;
    const on = d.issuedOn.toISOString().slice(0, 10);
    const headline = 'Is your proof of address still valid?';
    // ⚠️ A DOCUMENT CAN ALREADY BE PAST THREE MONTHS when this fires (the row
    // was filed before this check existed). "Too old in about 0 days" is not a
    // sentence; say what is actually true.
    const ageLine =
      d.daysLeft > 0
        ? `so it will be too old for a new application in about ${d.daysLeft} days.`
        : 'so it is already older than the three months a DFO accepts.';

    await this.persist({
      userId: d.userId,
      category: 'ACCOUNT',
      type: 'licence_centre_address_check',
      title: headline,
      body:
        `${d.title} is dated ${on}, ${d.daysOld} days ago. A DFO wants one from the last three months, ` +
        `${ageLine} ` +
        'Make sure it is still the one you would use, and add a newer one if it is not.',
      url: docPath,
      iconKey: 'kyc',
      linkedType: 'credential',
      linkedId: d.credentialId,
      dismissible: true,
    });

    if (d.smsEnabled) {
      await this.sendSms(
        d.phone,
        `ALL Outdoor: please check the proof of address in your Document Centre is still valid. Check it: ${url}`,
        `lc-address-${d.credentialId}`,
      );
    }

    if (d.emailEnabled) {
      const html = this.email({
        status: { tone: 'pending', label: 'Check it' },
        headline,
        body:
          `Hi ${b(d.name)}, the proof of address you keep on file is dated ${b(on)} (${d.daysOld} days ago). ` +
          'A DFO accepts a proof of address from the last three months, ' +
          (d.daysLeft > 0
            ? `so it will be too old for a new application in about ${d.daysLeft} days. `
            : 'so it is already older than that. ') +
          'Make sure it is still the one you would use, and add a newer one in your Document Centre if it is not.',
        cta: { label: 'Open Document Centre', url },
        preheader: `${d.title}: still valid?`,
      });
      await this.send(d.email, headline, html);
    }
  }

  // ---------------------------------------------------------------
  // The SAPS application tracker read a status it had not seen before.
  //
  // ⚠️ NEUTRAL WORDING IS THE WHOLE COPY BRIEF. We are reading a PUBLIC
  // SAPS page on the member's behalf and noticing that it changed; SAPS
  // did not tell us, and we decided nothing. No sentence here may suggest
  // the outcome is ours, that we are connected to SAPS, or that a status
  // is final — an email from us saying "your licence was approved" is a
  // representation we have no standing to make. It quotes the page, dates
  // it, and names the DFO as the person to ask.
  //
  // ⚠️ NO SMS IN v1 and that is deliberate. A status change is worth an
  // inbox row and a push; it is not worth a charged SMS on a figure that
  // SAPS may revise tomorrow.
  // ---------------------------------------------------------------
  async trackedApplicationChanged(d: {
    userId: string;
    email: string;
    name: string;
    /** The TrackedApplication id — the push tag and the deep link. */
    trackedId: string;
    /** Member-typed label, or the application number. Escaped in HTML. */
    label: string;
    previousStatus: string | null;
    status: string | null;
    statusDate: Date | null;
    emailEnabled: boolean;
  }) {
    const url = `${this.appUrl}/licence-centre/tracking/${d.trackedId}`;
    const shown = d.status ?? 'a new status';
    const on = d.statusDate ? d.statusDate.toISOString().slice(0, 10) : null;

    await this.persist({
      userId: d.userId,
      category: 'ACCOUNT',
      type: 'tracked_application_changed',
      title: 'Your application moved',
      // Plain text — no escaping here, and it never claims an outcome.
      body:
        `${d.label} now reads "${shown}" on the SAPS enquiry` +
        (on ? `, as at ${on}` : '') +
        (d.previousStatus ? ` — previously "${d.previousStatus}".` : '.') +
        ' We read this from the public SAPS enquiry on your behalf; we are not affiliated with SAPS.',
      url: `/licence-centre/tracking/${d.trackedId}`,
      iconKey: 'kyc',
      linkedType: 'tracked_application',
      linkedId: d.trackedId,
      dismissible: true,
    });

    if (!d.emailEnabled) return;

    // b() escapes: label is member-typed, status/date come off the page.
    const html = this.email({
      status: { tone: 'pending', label: 'Updated' },
      headline: 'There is a new status on your application',
      rows: [
        { label: 'Now reads', value: b(shown) },
        ...(on ? [{ label: 'Dated', value: b(on) }] : []),
        ...(d.previousStatus
          ? [{ label: 'Previously', value: b(d.previousStatus) }]
          : []),
      ],
      body:
        `Hi ${b(d.name)}, the SAPS firearm status enquiry changed for ${b(d.label)}. ` +
        'We read the public enquiry for you and kept what it now says; nothing here is a decision by us. ' +
        'SAPS is the only authority on your application — if anything looks wrong or has not moved as expected, your DFO is the person to ask.',
      cta: { label: 'Open your tracker', url },
      preheader: `${d.label}: the SAPS enquiry now reads ${shown}`,
    });
    await this.send(d.email, 'Your application moved', html);
  }

  private async sendSms(
    to: string | null | undefined,
    message: string,
    reference: string,
    opts?: {
      /** Delivery-essential service message (courier PIN / waybill):
       *  bypasses the SMS-mute preference. Muting is for notification
       *  chatter — a muted seller still needs the PIN to hand over the
       *  parcel. Use sparingly; everything else respects the mute. */
      critical?: boolean;
    },
  ) {
    if (!to || to.trim().length === 0) return;
    if (!opts?.critical && (await this.smsMuted(to))) {
      this.logger.debug(`SMS muted by preference → ${to} (${reference})`);
      return;
    }
    try {
      await this.sms.sendSms({ to: to.trim(), message, reference });
    } catch (err) {
      this.logger.warn(
        `SMS failed → ${to} (${reference}): ${(err as Error).message}`,
      );
    }
  }

  // ─────────────────── Notification preference gate ──────────────────
  // A registered user can mute email or SMS entirely. NotificationsService
  // is the single chokepoint for both channels, so the check lives here.
  // Resolves the recipient by address and fails OPEN — a lookup error must
  // never silently swallow a notification. Anonymous recipients (no
  // matching user, e.g. a checkout email before sign-up) are always sent.
  // ---------------------------------------------------------------
  // THE SELLER'S CONSENT LINK, BY EMAIL.
  //
  // Operator, 2026-08-28: "Email so we can send him an email with the link to
  // open a form he can fill out with an upload and Scan QR method to get any
  // documents to us."
  //
  // ⚠️ HE IS NOT OUR USER AND NEVER WILL BE. So this cannot go through
  // persistByEmail — that resolves an address to a User row and silently does
  // nothing when there is not one, which is every seller. It sends directly,
  // the same way sap534ForSeller already emails a seller who has no account.
  //
  // ⚠️ AND IT NAMES THE FIREARM AND THE BUYER IN THE SUBJECT. A stranger
  // receiving a link about a firearm transfer needs to know, before opening
  // anything, who it is from and what it concerns. Anything vaguer reads as
  // phishing, and a seller who deletes it as phishing is a stalled
  // application nobody can explain.
  // ---------------------------------------------------------------
  async sellerConsentInvite(d: {
    email: string;
    sellerName: string;
    applicantName: string;
    firearmLine: string;
    url: string;
    /** Hours the link stays live, so the mail can say it rather than imply it. */
    expiresInHours: number;
  }) {
    const html = this.email({
      status: { tone: 'pending', label: 'Consent needed' },
      headline: 'Confirm a firearm you are selling',
      body:
        `Hi ${b(d.sellerName)}, ${b(d.applicantName)} is applying to the SAPS for a licence ` +
        `over a firearm they are buying from you — ${b(d.firearmLine)}.<br><br>` +
        'Before that application can be lodged, the current owner has to confirm the ' +
        'firearm is lawfully theirs and sign one section of the form. That is you, and ' +
        'it takes about two minutes on your phone.<br><br>' +
        'You will be asked to photograph or upload your licence card and your ID, and to ' +
        'sign a short declaration. <b>Each document is saved the moment you send it</b>, ' +
        'so you can stop and come back, and you can remove anything you sent by mistake.',
      rows: [
        { label: 'Firearm', value: d.firearmLine },
        { label: 'Applicant', value: d.applicantName },
        { label: 'Link valid for', value: `${d.expiresInHours} hours` },
      ],
      cta: { label: 'Open the form', url: d.url },
      preheader: `${d.applicantName} needs your consent for ${d.firearmLine}`,
    });
    await this.send(
      d.email,
      `${d.applicantName} needs your consent — ${d.firearmLine}`,
      html,
    );
  }

  private async emailMuted(to: string): Promise<boolean> {
    try {
      const u = await this.prisma.user.findUnique({
        where: { email: to.trim() },
        select: { notifyEmailEnabled: true },
      });
      return u ? u.notifyEmailEnabled === false : false;
    } catch {
      return false;
    }
  }

  private async smsMuted(to: string): Promise<boolean> {
    try {
      const u = await this.prisma.user.findFirst({
        where: { phone: to.trim() },
        select: { notifySmsEnabled: true },
      });
      return u ? u.notifySmsEnabled === false : false;
    } catch {
      return false;
    }
  }
}

// SMS segments are 160 chars (or 70 for GSM-extended). Long listing
// titles eat budget fast — trim with an ellipsis so messages stay in
// one segment per send.
function truncate(s: string, max: number): string {
  if (s.length <= max) return s;
  return s.slice(0, max - 1) + '…';
}

// Friendly shipping-method label for emails. The template literal
// rendering elsewhere shows "DEALER_TRANSFER" which looks raw; this
// turns it into something a buyer recognises.
function prettyShippingMethod(method: string | null | undefined): string {
  if (!method) return 'TBD';
  switch (method) {
    // This describes the SHAPE of the delivery, not the company carrying it.
    // Bob Go is the only courier rail and it is always door-to-door; a buyer
    // is never sent to a locker. Where a specific point matters the copy
    // already names it.
    case 'COURIER':
      return 'Door delivery';
    // Firearms: exactly two hand-overs, both through a licensed dealer.
    // Never "private collection".
    case 'DEALER_TRANSFER':
      return 'Dealer stock transfer';
    case 'PRIVATE_ARRANGE':
      // Not "at a dealer": the same rail is used for accessories handed over at
      // a coffee shop. The shape is an in-person handover either way. (2026-11-24
      // a R10 scope-covers sale told the buyer "Arrange privately at a dealer".)
      return 'Meet in person';
    default:
      return method.replace(/_/g, ' ').toLowerCase();
  }
}

// Same idea but specifically for the "courier" slot on the
// sale-shipped template — COURIER is the only realistic value once
// we're at the dispatched stage. Anything else collapses to a generic
// label.
function prettyCourier(method: string | null | undefined): string {
  // Same reasoning as prettyShippingMethod: the slot is not a carrier name.
  // Bob Go is the only courier rail, so name it for the buyer.
  if (method === 'COURIER') return 'Bob Go';
  return 'Courier';
}

// Pretty service name for credit-alert emails/SMS. We store the
// service key as a lowercase slug ('smsportal', 'cloudinary', etc.) in
// CreditSnapshot.service for stable joins, but the operator should
// see the brand name in their inbox / SMS.
function prettyServiceName(slug: string): string {
  switch (slug) {
    case 'smsportal':
      return 'SMSPortal';
    case 'cloudinary':
      return 'Cloudinary';
    case 'anthropic':
      return 'Anthropic';
    case 'gemini':
      return 'Gemini API';
    default:
      return slug;
  }
}

// Human-readable short date used by templates' "Date" / "Listed on"
// rows. Kept SA-locale so it matches the rest of the UI.
function formatDateShort(d: Date): string {
  return d.toLocaleDateString('en-ZA', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}
