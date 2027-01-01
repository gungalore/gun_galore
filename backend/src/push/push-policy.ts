import { NotificationCategory } from '@prisma/client';

/**
 * Pure member push policy.
 *
 * No database / Nest / web-push imports here — every rule is a function of a
 * preference snapshot, a notification category, its urgency and an instant.
 * PushService calls this for the enqueue gate and PushDispatchService calls
 * it again at dispatch time, so both paths agree on:
 *
 *   - mute       : muted category → SKIP (in-app inbox untouched)
 *   - quiet hours: ALL member pushes hold, including urgent / action-required
 *                  (start == end disables, midnight wrap supported, DST safe)
 *   - daily cap  : non-urgent only, rolling 24h SENT count per user
 *
 * The one subtlety worth repeating: these preferences are push-ONLY. The
 * existing PushSubscription.category array still backs hasActiveSubscription()
 * / pushEnabledFor(), which drive the SMS fallback. Nothing in this module
 * touches that array, so mutes and quiet hours never cause a fallback SMS.
 */

export const PUSH_DEFAULT_TIMEZONE = 'Africa/Johannesburg';
export const PUSH_DEFAULT_QUIET_START_MINUTE = 1320; // 22:00
export const PUSH_DEFAULT_QUIET_END_MINUTE = 420; // 07:00
export const PUSH_DEFAULT_DAILY_CAP = 6;
export const PUSH_DAILY_CAP_MAX = 100;

export interface PushPolicyPreferences {
  timezone: string;
  quietHoursEnabled: boolean;
  quietStartMinute: number;
  quietEndMinute: number;
  dailyCap: number;
  mutedCategories: NotificationCategory[];
}

export const DEFAULT_PUSH_PREFERENCES: PushPolicyPreferences = {
  timezone: PUSH_DEFAULT_TIMEZONE,
  quietHoursEnabled: true,
  quietStartMinute: PUSH_DEFAULT_QUIET_START_MINUTE,
  quietEndMinute: PUSH_DEFAULT_QUIET_END_MINUTE,
  dailyCap: PUSH_DEFAULT_DAILY_CAP,
  mutedCategories: [],
};

export type PushPolicySkipReason = 'muted';
export type PushPolicyHoldReason = 'quiet_hours' | 'daily_cap';
export type PushPolicyReason = PushPolicySkipReason | PushPolicyHoldReason;

export type PushPolicyDecision =
  | { action: 'send' }
  | { action: 'skip'; reason: PushPolicySkipReason }
  | { action: 'hold'; reason: PushPolicyHoldReason; dueAt: Date };

export interface PushPolicyInput {
  preferences: PushPolicyPreferences;
  category: NotificationCategory;
  urgent: boolean;
  /** SENT non-urgent push messages for this user in the trailing 24h. */
  sentNonUrgentLast24h: number;
  at: Date;
}

export interface NextAllowedOptions {
  category?: NotificationCategory;
  urgent?: boolean;
  /** SENT non-urgent push messages for this user in the trailing 24h. */
  sentNonUrgentLast24h?: number;
}

export interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

// ─── Validation ──────────────────────────────────────────────────────

export function isValidIanaTimeZone(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const tz = value.trim();
  if (!tz || tz !== value) return false;
  try {
    // Intl is the platform's IANA database. An unknown or malformed zone
    // throws RangeError here.
    new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(new Date(0));
    return true;
  } catch {
    return false;
  }
}

export function isValidMinuteOfDay(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 1439
  );
}

export function isNotificationCategory(
  value: unknown,
): value is NotificationCategory {
  return value === 'BUYER' || value === 'SELLER' || value === 'ACCOUNT';
}

// ─── Timezone helpers ────────────────────────────────────────────────

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatterCache.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatterCache.set(timeZone, formatter);
  }
  return formatter;
}

/** Stored rows are validated at the API, but a hand-edited value must never
 *  crash a cron sweep. Fall back to the product default zone. */
function safeTimeZone(timeZone: string): string {
  return isValidIanaTimeZone(timeZone) ? timeZone : PUSH_DEFAULT_TIMEZONE;
}

export function getZonedParts(date: Date, timeZone: string): ZonedParts {
  const parts = formatterFor(safeTimeZone(timeZone)).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes): number => {
    const value = parts.find((p) => p.type === type)?.value;
    return value === undefined ? 0 : Number(value);
  };
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour'),
    minute: get('minute'),
    second: get('second'),
  };
}

export function localMinuteOfDay(date: Date, timeZone: string): number {
  const p = getZonedParts(date, timeZone);
  return p.hour * 60 + p.minute;
}

function timeZoneOffsetMs(date: Date, timeZone: string): number {
  const p = getZonedParts(date, timeZone);
  const asUtc = Date.UTC(
    p.year,
    p.month - 1,
    p.day,
    p.hour,
    p.minute,
    p.second,
    date.getUTCMilliseconds(),
  );
  return asUtc - date.getTime();
}

function addCalendarDays(
  year: number,
  month: number,
  day: number,
  days: number,
): { year: number; month: number; day: number } {
  const d = new Date(Date.UTC(year, month - 1, day + days));
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
}

/**
 * Convert a local wall-clock date + minute-of-day in `timeZone` to a UTC
 * instant. Handles DST gaps/overlaps:
 *   - overlap (fall back): the earlier of the two matching instants.
 *   - gap (spring forward): the local time shifted forward (later instant),
 *     matching how the platform's Intl formatting skips the missing hour.
 */
function localTimeToUtc(
  year: number,
  month: number,
  day: number,
  minuteOfDay: number,
  timeZone: string,
): Date {
  const tz = safeTimeZone(timeZone);
  const hour = Math.floor(minuteOfDay / 60);
  const minute = minuteOfDay % 60;
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  const offset1 = timeZoneOffsetMs(new Date(guess), tz);
  const candidate1 = guess - offset1;
  const offset2 = timeZoneOffsetMs(new Date(candidate1), tz);
  if (offset2 === offset1) return new Date(candidate1);
  const candidate2 = guess - offset2;
  return new Date(Math.max(candidate1, candidate2));
}

function clampMinute(value: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  const n = Math.trunc(value);
  if (n < 0) return 0;
  if (n > 1439) return 1439;
  return n;
}

function safeQuietStart(prefs: PushPolicyPreferences): number {
  return clampMinute(prefs.quietStartMinute, PUSH_DEFAULT_QUIET_START_MINUTE);
}

function safeQuietEnd(prefs: PushPolicyPreferences): number {
  return clampMinute(prefs.quietEndMinute, PUSH_DEFAULT_QUIET_END_MINUTE);
}

// ─── Rules ───────────────────────────────────────────────────────────

export function isMutedForCategory(
  preferences: PushPolicyPreferences,
  category: NotificationCategory,
): boolean {
  return (preferences.mutedCategories ?? []).includes(category);
}

/** Is `at` inside the member's local quiet window [start, end)? */
export function isQuietHours(
  preferences: PushPolicyPreferences,
  at: Date,
): boolean {
  if (!preferences.quietHoursEnabled) return false;
  const start = safeQuietStart(preferences);
  const end = safeQuietEnd(preferences);
  // start == end is the explicit "quiet hours off" encoding.
  if (start === end) return false;
  const minute = localMinuteOfDay(at, safeTimeZone(preferences.timezone));
  if (start < end) return minute >= start && minute < end;
  // Midnight wrap, e.g. 22:00 → 07:00.
  return minute >= start || minute < end;
}

/**
 * The first instant at/after `at` when the member's local clock is outside
 * quiet hours. Returns `at` unchanged when quiet hours are not active.
 *
 * Minute-granularity walk around the wall-clock candidate makes this correct
 * across DST gaps (where the nominal quiet end does not exist) and repeated
 * hours (where the nominal end can occur before `at` or the window can reopen).
 */
export function nextQuietEnd(
  preferences: PushPolicyPreferences,
  at: Date,
): Date {
  if (!isQuietHours(preferences, at)) return new Date(at.getTime());

  const tz = safeTimeZone(preferences.timezone);
  const start = safeQuietStart(preferences);
  const end = safeQuietEnd(preferences);
  const parts = getZonedParts(at, tz);
  const localMinute = parts.hour * 60 + parts.minute;

  let year = parts.year;
  let month = parts.month;
  let day = parts.day;
  // Wrapped window and we are in its evening half → the end is tomorrow.
  if (start > end && localMinute >= start) {
    const next = addCalendarDays(year, month, day, 1);
    year = next.year;
    month = next.month;
    day = next.day;
  }

  let result = localTimeToUtc(year, month, day, end, tz);
  let guard = 0;
  // Ensure we are strictly after `at` (DST overlap can yield an instant that
  // already passed, e.g. the first 01:30 when the repeated hour is still on).
  while (result.getTime() <= at.getTime() && guard++ < 3 * 24 * 60) {
    result = new Date(result.getTime() + 60_000);
  }
  guard = 0;
  // In a spring-forward gap the wall-clock end never exists. Walk back to the
  // first non-quiet minute (the transition instant) rather than waking late.
  while (
    result.getTime() - 60_000 > at.getTime() &&
    !isQuietHours(preferences, new Date(result.getTime() - 60_000)) &&
    guard++ < 3 * 24 * 60
  ) {
    result = new Date(result.getTime() - 60_000);
  }
  guard = 0;
  // Defensive: if the candidate still sits inside a reopened quiet window,
  // advance until it is genuinely allowed.
  while (isQuietHours(preferences, result) && guard++ < 3 * 24 * 60) {
    result = new Date(result.getTime() + 60_000);
  }
  return result;
}

/** Start of the member's NEXT local calendar day (UTC instant). */
export function nextLocalDayStart(
  preferences: PushPolicyPreferences,
  at: Date,
): Date {
  const tz = safeTimeZone(preferences.timezone);
  const parts = getZonedParts(at, tz);
  const next = addCalendarDays(parts.year, parts.month, parts.day, 1);
  let result = localTimeToUtc(next.year, next.month, next.day, 0, tz);

  // In the rare zones where midnight is skipped by DST, localTimeToUtc shifts
  // forward to the first wall-clock minute that exists (01:00) — already the
  // first instant of the new local day. Guard against round-tripping back onto
  // the current date.
  const sameLocalDay = (d: Date): boolean => {
    const p = getZonedParts(d, tz);
    return (
      p.year === parts.year && p.month === parts.month && p.day === parts.day
    );
  };
  let guard = 0;
  while (
    (result.getTime() <= at.getTime() || sameLocalDay(result)) &&
    guard++ < 2 * 24 * 60
  ) {
    result = new Date(result.getTime() + 60_000);
  }
  return result;
}

/**
 * When a non-urgent push held by the daily cap becomes eligible again: the
 * next local midnight, pushed forward out of quiet hours when they would
 * still be active then.
 */
export function nextCapResetAt(
  preferences: PushPolicyPreferences,
  at: Date,
): Date {
  const midnight = nextLocalDayStart(preferences, at);
  if (isQuietHours(preferences, midnight)) {
    return nextQuietEnd(preferences, midnight);
  }
  return midnight;
}

/**
 * Earliest instant the member can receive this push, or null when the
 * category is muted. Returns `at` when the push is allowed right now.
 */
export function nextAllowedAt(
  preferences: PushPolicyPreferences,
  at: Date,
  options: NextAllowedOptions = {},
): Date | null {
  if (
    options.category &&
    isMutedForCategory(preferences, options.category)
  ) {
    return null;
  }
  const urgent = options.urgent ?? false;
  const sent = Math.max(0, options.sentNonUrgentLast24h ?? 0);
  if (isQuietHours(preferences, at)) return nextQuietEnd(preferences, at);
  if (!urgent && sent >= Math.max(0, preferences.dailyCap)) {
    return nextCapResetAt(preferences, at);
  }
  return new Date(at.getTime());
}

/**
 * The single policy decision used by both the enqueue gate and dispatch.
 * Order matters: mute wins over everything (never push a muted category);
 * quiet hours hold ALL categories and urgencies; the cap only holds
 * non-urgent pushes. `dailyCap <= 0` therefore blocks all non-urgent pushes.
 */
export function evaluatePushPolicy(input: PushPolicyInput): PushPolicyDecision {
  const { preferences, category, urgent, at } = input;
  if (isMutedForCategory(preferences, category)) {
    return { action: 'skip', reason: 'muted' };
  }
  if (isQuietHours(preferences, at)) {
    return {
      action: 'hold',
      reason: 'quiet_hours',
      dueAt: nextQuietEnd(preferences, at),
    };
  }
  const sent = Math.max(0, input.sentNonUrgentLast24h);
  if (!urgent && sent >= Math.max(0, preferences.dailyCap)) {
    return {
      action: 'hold',
      reason: 'daily_cap',
      dueAt: nextCapResetAt(preferences, at),
    };
  }
  return { action: 'send' };
}
