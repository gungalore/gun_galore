export const SALE_DEADLINE_KINDS = [
  'offer_response',
  'counter_offer_response',
  'accepted_offer_payment',
  'auction_winner_payment',
  'seller_acceptance_window',
  'seller_dispatch_deadline',
  'courier_delivery_confirmation',
  'private_arrange_auto_release',
] as const;

export type SaleDeadlineKind = (typeof SALE_DEADLINE_KINDS)[number];
export type SaleDeadlineViewerRole = 'BUYER' | 'SELLER';
export type SaleDeadlineTone = 'red' | 'amber' | 'neutral';

export interface SaleDeadlineAction {
  label: string;
  href: string;
}

export interface SaleDeadlineItem {
  id: string;
  kind: SaleDeadlineKind;
  label: string;
  viewerRole: SaleDeadlineViewerRole;
  needsYou: boolean;
  listingId: string;
  listingTitle: string;
  offerId?: string | null;
  transactionId?: string | null;
  deadlineAt: string;
  action: SaleDeadlineAction;
  consequence: string;
}

export interface SaleDeadlinesPayload {
  serverNow: string;
  items: SaleDeadlineItem[];
}

/**
 * Optional translator supplied by the component that renders the board. Keys
 * are relative to the `SaleDeadlines` message namespace. When omitted, the
 * formatters keep their original English output so the pure helpers (and the
 * non-localised callers) behave exactly as before.
 */
export type SaleDeadlineTranslate = (
  key: string,
  values?: Record<string, string | number>,
) => string;

export const SALE_DEADLINE_REFRESH_MS = 30_000;
export const SALE_DEADLINE_CLOCK_MS = 1_000;

const KNOWN_KINDS = new Set<string>(SALE_DEADLINE_KINDS);
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const SAST_OFFSET_MS = 2 * HOUR_MS;
const MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function parseTimestamp(value: unknown): number | null {
  if (!isNonEmptyString(value)) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function normalizeItem(raw: unknown): SaleDeadlineItem | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.kind !== 'string' || !KNOWN_KINDS.has(raw.kind)) return null;
  if (
    !isNonEmptyString(raw.id) ||
    !isNonEmptyString(raw.label) ||
    (raw.viewerRole !== 'BUYER' && raw.viewerRole !== 'SELLER') ||
    typeof raw.needsYou !== 'boolean' ||
    !isNonEmptyString(raw.listingId) ||
    !isNonEmptyString(raw.listingTitle) ||
    !isNonEmptyString(raw.consequence) ||
    parseTimestamp(raw.deadlineAt) === null ||
    !isRecord(raw.action) ||
    !isNonEmptyString(raw.action.label) ||
    !isNonEmptyString(raw.action.href)
  ) {
    return null;
  }

  return {
    id: raw.id,
    kind: raw.kind as SaleDeadlineKind,
    label: raw.label,
    viewerRole: raw.viewerRole,
    needsYou: raw.needsYou,
    listingId: raw.listingId,
    listingTitle: raw.listingTitle,
    offerId: typeof raw.offerId === 'string' ? raw.offerId : null,
    transactionId:
      typeof raw.transactionId === 'string' ? raw.transactionId : null,
    deadlineAt: raw.deadlineAt as string,
    action: { label: raw.action.label, href: raw.action.href },
    consequence: raw.consequence,
  };
}

/**
 * Turn an untrusted endpoint payload into the exact shape the board renders.
 * Unknown future kinds are ignored rather than breaking the whole snapshot;
 * a missing/invalid server clock means the snapshot is unusable.
 */
export function normalizeSaleDeadlinesPayload(
  raw: unknown,
): SaleDeadlinesPayload | null {
  if (!isRecord(raw) || parseTimestamp(raw.serverNow) === null) return null;
  if (!Array.isArray(raw.items)) return null;

  const items: SaleDeadlineItem[] = [];
  for (const candidate of raw.items) {
    const item = normalizeItem(candidate);
    if (item) items.push(item);
  }

  return { serverNow: raw.serverNow as string, items };
}

/**
 * Two groups in display order. Within each group the earliest deadline is
 * first, which also puts anything already overdue at the top.
 */
export function groupSaleDeadlines(
  items: readonly SaleDeadlineItem[],
): { needsAction: SaleDeadlineItem[]; waiting: SaleDeadlineItem[] } {
  const sorted = [...items].sort(
    (a, b) => Date.parse(a.deadlineAt) - Date.parse(b.deadlineAt),
  );
  return {
    needsAction: sorted.filter((item) => item.needsYou),
    waiting: sorted.filter((item) => !item.needsYou),
  };
}

export function serverClockOffsetMs(
  serverNow: string,
  deviceNowMs: number,
): number {
  return Date.parse(serverNow) - deviceNowMs;
}

export function remainingMsAt(
  deadlineAt: string,
  correctedNowMs: number,
): number {
  return Date.parse(deadlineAt) - correctedNowMs;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function countdownTone(remainingMs: number): SaleDeadlineTone {
  if (remainingMs <= 6 * HOUR_MS) return 'red';
  if (remainingMs <= 24 * HOUR_MS) return 'amber';
  return 'neutral';
}

/** Visual countdown: mm:ss under an hour, Nh Nm under a day, otherwise Nd Nh. */
export function formatCountdown(
  remainingMs: number,
  translate?: SaleDeadlineTranslate,
): string {
  if (!Number.isFinite(remainingMs)) return '—';
  if (remainingMs <= 0) {
    return translate ? translate('overdue') : 'Overdue — finalising the outcome';
  }

  const ms = Math.floor(remainingMs);
  if (ms < HOUR_MS) {
    const totalSeconds = Math.floor(ms / 1000);
    return `${pad2(Math.floor(totalSeconds / 60))}:${pad2(totalSeconds % 60)}`;
  }
  if (ms < DAY_MS) {
    return `${Math.floor(ms / HOUR_MS)}h ${Math.floor((ms % HOUR_MS) / 60_000)}m`;
  }
  return `${Math.floor(ms / DAY_MS)}d ${Math.floor((ms % DAY_MS) / HOUR_MS)}h`;
}

function plural(n: number, unit: string): string {
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
}

/** Screen-reader wording for the same value, without a per-second live region. */
export function describeCountdown(
  remainingMs: number,
  translate?: SaleDeadlineTranslate,
): string {
  if (!Number.isFinite(remainingMs)) {
    return translate ? translate('describe.unavailable') : 'deadline unavailable';
  }
  if (remainingMs <= 0) {
    return translate
      ? translate('describe.overdue')
      : 'overdue, finalising the outcome';
  }

  const ms = Math.max(0, Math.floor(remainingMs));
  if (ms < HOUR_MS) {
    const totalSeconds = Math.max(1, Math.ceil(ms / 1000));
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    if (translate) {
      return translate('describe.minutesSeconds', { minutes, seconds });
    }
    return `${plural(minutes, 'minute')} ${plural(seconds, 'second')} remaining`;
  }
  if (ms < DAY_MS) {
    const hours = Math.floor(ms / HOUR_MS);
    const minutes = Math.floor((ms % HOUR_MS) / 60_000);
    if (translate) {
      return translate('describe.hoursMinutes', { hours, minutes });
    }
    return `${plural(hours, 'hour')} ${plural(minutes, 'minute')} remaining`;
  }
  const days = Math.floor(ms / DAY_MS);
  const hours = Math.floor((ms % DAY_MS) / HOUR_MS);
  if (translate) {
    return translate('describe.daysHours', { days, hours });
  }
  return `${plural(days, 'day')} ${plural(hours, 'hour')} remaining`;
}

/** Absolute deadline in South African Standard Time (UTC+2, no DST). */
export function formatAbsoluteDeadline(deadlineAt: string): string {
  const ms = Date.parse(deadlineAt);
  if (!Number.isFinite(ms)) return '—';
  const d = new Date(ms + SAST_OFFSET_MS);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())} SAST`;
}

export function formatAccessibleDeadline(
  item: Pick<SaleDeadlineItem, 'label' | 'deadlineAt'>,
  remainingMs: number,
  translate?: SaleDeadlineTranslate,
): string {
  const absolute = formatAbsoluteDeadline(item.deadlineAt);
  if (remainingMs <= 0) {
    return translate
      ? translate('accessible.overdue', {
          label: item.label,
          deadline: absolute,
        })
      : `${item.label}: overdue, finalising the outcome. Deadline was ${absolute}.`;
  }
  if (translate) {
    return translate('accessible.remaining', {
      label: item.label,
      remaining: describeCountdown(remainingMs, translate),
      deadline: absolute,
    });
  }
  return `${item.label}: ${describeCountdown(remainingMs)}. Deadline ${absolute}.`;
}
