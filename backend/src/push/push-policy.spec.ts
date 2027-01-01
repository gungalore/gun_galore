import {
  DEFAULT_PUSH_PREFERENCES,
  PushPolicyPreferences,
  evaluatePushPolicy,
  getZonedParts,
  isQuietHours,
  isValidIanaTimeZone,
  nextAllowedAt,
  nextCapResetAt,
  nextLocalDayStart,
  nextQuietEnd,
} from './push-policy';

function prefs(over: Partial<PushPolicyPreferences> = {}): PushPolicyPreferences {
  return { ...DEFAULT_PUSH_PREFERENCES, ...over };
}

/** 2027-01-02 07:00 Africa/Johannesburg (UTC+2). */
const SAST_0700 = new Date('2027-01-02T05:00:00.000Z');

describe('push-policy', () => {
  describe('isValidIanaTimeZone', () => {
    it('accepts real IANA zones and rejects malformed / unknown ones', () => {
      expect(isValidIanaTimeZone('Africa/Johannesburg')).toBe(true);
      expect(isValidIanaTimeZone('Europe/London')).toBe(true);
      expect(isValidIanaTimeZone('UTC')).toBe(true);
      expect(isValidIanaTimeZone('Not/AZone')).toBe(false);
      expect(isValidIanaTimeZone('')).toBe(false);
      expect(isValidIanaTimeZone(' Africa/Johannesburg ')).toBe(false);
      expect(isValidIanaTimeZone(null)).toBe(false);
      expect(isValidIanaTimeZone(123)).toBe(false);
    });
  });

  describe('timezone conversion', () => {
    it('reads local parts in the preference zone, including midnight', () => {
      expect(getZonedParts(new Date('2027-01-01T22:00:00.000Z'), 'Africa/Johannesburg')).toEqual({
        year: 2027,
        month: 1,
        day: 2,
        hour: 0,
        minute: 0,
        second: 0,
      });
      expect(getZonedParts(new Date('2026-03-08T07:00:00.000Z'), 'America/New_York')).toEqual({
        year: 2026,
        month: 3,
        day: 8,
        hour: 3,
        minute: 0,
        second: 0,
      });
    });
  });

  describe('quiet hours', () => {
    it('holds during the wrapped evening window and schedules the next local quiet end', () => {
      // 23:30 SAST on Jan 1 → quiet until 07:00 SAST Jan 2 (05:00Z).
      const decision = evaluatePushPolicy({
        preferences: prefs(),
        category: 'BUYER',
        urgent: true,
        sentNonUrgentLast24h: 0,
        at: new Date('2027-01-01T21:30:00.000Z'),
      });
      expect(decision).toEqual({
        action: 'hold',
        reason: 'quiet_hours',
        dueAt: SAST_0700,
      });
    });

    it('holds during the after-midnight half and ends at 07:00 local', () => {
      // 06:59 SAST Jan 2 → still quiet, ends one minute later.
      const decision = evaluatePushPolicy({
        preferences: prefs(),
        category: 'SELLER',
        urgent: false,
        sentNonUrgentLast24h: 0,
        at: new Date('2027-01-02T04:59:00.000Z'),
      });
      expect(decision).toEqual({
        action: 'hold',
        reason: 'quiet_hours',
        dueAt: SAST_0700,
      });
      expect(isQuietHours(prefs(), SAST_0700)).toBe(false);
      expect(isQuietHours(prefs(), new Date('2027-01-01T20:00:00.000Z'))).toBe(true); // 22:00 SAST
    });

    it('is allowed at the exact quiet end boundary', () => {
      const decision = evaluatePushPolicy({
        preferences: prefs(),
        category: 'BUYER',
        urgent: false,
        sentNonUrgentLast24h: 0,
        at: SAST_0700,
      });
      expect(decision).toEqual({ action: 'send' });
    });

    it('holds urgent action-required pushes during quiet hours', () => {
      const at = new Date('2027-01-01T22:00:00.000Z'); // 00:00 SAST
      expect(
        evaluatePushPolicy({
          preferences: prefs(),
          category: 'ACCOUNT',
          urgent: true,
          sentNonUrgentLast24h: 0,
          at,
        }),
      ).toMatchObject({ action: 'hold', reason: 'quiet_hours' });
    });

    it('treats start == end as quiet hours disabled', () => {
      const p = prefs({ quietStartMinute: 60, quietEndMinute: 60 });
      const at = new Date('2027-01-01T23:30:00.000Z'); // 01:30 SAST
      expect(isQuietHours(p, at)).toBe(false);
      expect(
        evaluatePushPolicy({
          preferences: p,
          category: 'BUYER',
          urgent: false,
          sentNonUrgentLast24h: 0,
          at,
        }),
      ).toEqual({ action: 'send' });
      expect(nextQuietEnd(p, at).getTime()).toBe(at.getTime());
    });

    it('does not hold when quietHoursEnabled is false', () => {
      const p = prefs({ quietHoursEnabled: false });
      const at = new Date('2027-01-01T21:30:00.000Z');
      expect(isQuietHours(p, at)).toBe(false);
      expect(
        evaluatePushPolicy({
          preferences: p,
          category: 'BUYER',
          urgent: false,
          sentNonUrgentLast24h: 0,
          at,
        }),
      ).toEqual({ action: 'send' });
    });

    it('handles a non-wrapping daytime window', () => {
      const p = prefs({ quietStartMinute: 780, quietEndMinute: 900 }); // 13:00–15:00
      const at = new Date('2027-01-01T11:30:00.000Z'); // 13:30 SAST
      expect(isQuietHours(p, at)).toBe(true);
      expect(nextQuietEnd(p, at)).toEqual(new Date('2027-01-01T13:00:00.000Z')); // 15:00 SAST
      expect(isQuietHours(p, new Date('2027-01-01T13:00:00.000Z'))).toBe(false);
    });
  });

  describe('DST transitions', () => {
    it('schedules the quiet end in the post-transition offset (spring forward)', () => {
      // America/New_York springs forward on 2026-03-08 at 02:00 local.
      const p = prefs({
        timezone: 'America/New_York',
        quietStartMinute: 1320,
        quietEndMinute: 360,
      });
      const at = new Date('2026-03-08T06:30:00.000Z'); // 01:30 EST
      expect(isQuietHours(p, at)).toBe(true);
      expect(nextQuietEnd(p, at)).toEqual(new Date('2026-03-08T10:00:00.000Z')); // 06:00 EDT
    });

    it('wakes at the spring-forward transition when the nominal quiet end does not exist', () => {
      const p = prefs({
        timezone: 'America/New_York',
        quietStartMinute: 1320,
        quietEndMinute: 150, // 02:30 — skipped on 2026-03-08
      });
      const at = new Date('2026-03-08T06:30:00.000Z'); // 01:30 EST
      const due = nextQuietEnd(p, at);
      expect(due).toEqual(new Date('2026-03-08T07:00:00.000Z')); // clocks jump to 03:00 EDT
      expect(isQuietHours(p, due)).toBe(false);
      expect(isQuietHours(p, new Date(due.getTime() - 60_000))).toBe(true);
    });

    it('schedules the quiet end with the post-fallback offset', () => {
      // America/New_York falls back on 2026-11-01 at 02:00 local.
      const p = prefs({
        timezone: 'America/New_York',
        quietStartMinute: 1320,
        quietEndMinute: 420,
      });
      const at = new Date('2026-11-01T05:30:00.000Z'); // 01:30 EDT (first pass)
      expect(nextQuietEnd(p, at)).toEqual(new Date('2026-11-01T12:00:00.000Z')); // 07:00 EST
      // During the repeated hour, local wall clock is quiet again.
      expect(isQuietHours(p, new Date('2026-11-01T06:15:00.000Z'))).toBe(true); // 01:15 EST
    });

    it('computes next local midnight across a DST change', () => {
      const p = prefs({ timezone: 'America/New_York' });
      const at = new Date('2026-03-08T15:00:00.000Z'); // 11:00 EDT
      expect(nextLocalDayStart(p, at)).toEqual(new Date('2026-03-09T04:00:00.000Z')); // 00:00 EDT
    });
  });

  describe('daily cap', () => {
    const cap6 = prefs({ quietHoursEnabled: false });

    it('allows while below the cap, holds at the boundary, and resets at next local midnight', () => {
      const at = new Date('2027-01-01T12:00:00.000Z'); // 14:00 SAST
      expect(
        evaluatePushPolicy({
          preferences: cap6,
          category: 'BUYER',
          urgent: false,
          sentNonUrgentLast24h: 5,
          at,
        }),
      ).toEqual({ action: 'send' });
      const held = evaluatePushPolicy({
        preferences: cap6,
        category: 'BUYER',
        urgent: false,
        sentNonUrgentLast24h: 6,
        at,
      });
      expect(held).toEqual({
        action: 'hold',
        reason: 'daily_cap',
        dueAt: new Date('2027-01-01T22:00:00.000Z'), // Jan 2 00:00 SAST
      });
      expect(
        evaluatePushPolicy({
          preferences: cap6,
          category: 'BUYER',
          urgent: false,
          sentNonUrgentLast24h: 9,
          at,
        }),
      ).toMatchObject({ action: 'hold', reason: 'daily_cap' });
    });

    it('lets urgent pushes bypass the cap', () => {
      const at = new Date('2027-01-01T12:00:00.000Z');
      expect(
        evaluatePushPolicy({
          preferences: cap6,
          category: 'BUYER',
          urgent: true,
          sentNonUrgentLast24h: 100,
          at,
        }),
      ).toEqual({ action: 'send' });
    });

    it('treats dailyCap 0 as blocking all non-urgent pushes', () => {
      const at = new Date('2027-01-01T12:00:00.000Z');
      expect(
        evaluatePushPolicy({
          preferences: prefs({ quietHoursEnabled: false, dailyCap: 0 }),
          category: 'BUYER',
          urgent: false,
          sentNonUrgentLast24h: 0,
          at,
        }),
      ).toMatchObject({ action: 'hold', reason: 'daily_cap' });
      expect(
        evaluatePushPolicy({
          preferences: prefs({ quietHoursEnabled: false, dailyCap: 0 }),
          category: 'BUYER',
          urgent: true,
          sentNonUrgentLast24h: 0,
          at,
        }),
      ).toEqual({ action: 'send' });
    });

    it('pushes the cap reset forward out of quiet hours when enabled', () => {
      // Default quiet 22:00–07:00: next midnight is inside quiet → hold until 07:00.
      const at = new Date('2027-01-01T13:00:00.000Z'); // 15:00 SAST
      const held = evaluatePushPolicy({
        preferences: prefs(),
        category: 'BUYER',
        urgent: false,
        sentNonUrgentLast24h: 6,
        at,
      });
      expect(held).toEqual({
        action: 'hold',
        reason: 'daily_cap',
        dueAt: new Date('2027-01-02T05:00:00.000Z'), // Jan 2 07:00 SAST
      });
    });

    it('uses next midnight directly when midnight is outside quiet hours', () => {
      const p = prefs({ quietStartMinute: 60, quietEndMinute: 300 }); // 01:00–05:00
      const at = new Date('2027-01-01T13:00:00.000Z'); // 15:00 SAST
      expect(nextCapResetAt(p, at)).toEqual(new Date('2027-01-01T22:00:00.000Z'));
    });
  });

  describe('mute', () => {
    it('skips muted categories even when urgent, without holding for quiet hours', () => {
      const p = prefs({ mutedCategories: ['BUYER'] });
      const at = new Date('2027-01-01T21:30:00.000Z'); // quiet window
      expect(
        evaluatePushPolicy({
          preferences: p,
          category: 'BUYER',
          urgent: true,
          sentNonUrgentLast24h: 99,
          at,
        }),
      ).toEqual({ action: 'skip', reason: 'muted' });
      expect(
        evaluatePushPolicy({
          preferences: p,
          category: 'SELLER',
          urgent: false,
          sentNonUrgentLast24h: 0,
          at: new Date('2027-01-01T12:00:00.000Z'),
        }),
      ).toEqual({ action: 'send' });
    });
  });

  describe('nextAllowedAt', () => {
    it('returns at when allowed, next quiet end when quiet, next cap reset when capped', () => {
      const at = new Date('2027-01-01T12:00:00.000Z'); // 14:00 SAST
      expect(nextAllowedAt(prefs(), at, { category: 'BUYER' })).toEqual(at);
      expect(
        nextAllowedAt(prefs(), at, {
          category: 'BUYER',
          urgent: false,
          sentNonUrgentLast24h: 6,
        }),
      ).toEqual(new Date('2027-01-02T05:00:00.000Z'));
      // Urgent bypasses the cap.
      expect(
        nextAllowedAt(prefs(), at, {
          category: 'BUYER',
          urgent: true,
          sentNonUrgentLast24h: 6,
        }),
      ).toEqual(at);
      // Quiet holds urgent too.
      const quietAt = new Date('2027-01-01T21:30:00.000Z');
      expect(
        nextAllowedAt(prefs(), quietAt, { category: 'BUYER', urgent: true }),
      ).toEqual(SAST_0700);
      // Muted → never.
      expect(
        nextAllowedAt(prefs({ mutedCategories: ['ACCOUNT'] }), at, {
          category: 'ACCOUNT',
        }),
      ).toBeNull();
    });
  });
});
