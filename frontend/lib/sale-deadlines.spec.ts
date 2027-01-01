import { describe, expect, it } from 'vitest';
import {
  SALE_DEADLINE_KINDS,
  countdownTone,
  formatAbsoluteDeadline,
  formatAccessibleDeadline,
  formatCountdown,
  groupSaleDeadlines,
  normalizeSaleDeadlinesPayload,
  remainingMsAt,
  serverClockOffsetMs,
  type SaleDeadlineItem,
} from './sale-deadlines';

const HOUR = 3_600_000;
const DAY = 86_400_000;
const NOW = '2026-12-25T10:00:00.000Z';
const NOW_MS = Date.parse(NOW);

function item(over: Partial<SaleDeadlineItem> = {}): SaleDeadlineItem {
  return {
    id: 'd1',
    kind: 'offer_response',
    label: 'Offer response window',
    viewerRole: 'BUYER',
    needsYou: true,
    listingId: 'l1',
    listingTitle: 'Listing one',
    offerId: 'o1',
    transactionId: null,
    deadlineAt: new Date(NOW_MS + 4 * HOUR).toISOString(),
    action: { label: 'Respond', href: '/my/offers#offer-o1' },
    consequence: 'Unanswered offers expire automatically.',
    ...over,
  };
}

describe('sale deadline countdown formatting', () => {
  it('shows overdue clearly at and below zero', () => {
    expect(formatCountdown(0)).toBe('Overdue — finalising the outcome');
    expect(formatCountdown(-1)).toBe('Overdue — finalising the outcome');
    expect(formatCountdown(-DAY)).toBe('Overdue — finalising the outcome');
  });

  it('formats seconds and minutes under an hour as mm:ss', () => {
    expect(formatCountdown(1_000)).toBe('00:01');
    expect(formatCountdown(45_000)).toBe('00:45');
    expect(formatCountdown(5 * 60_000 + 30_000)).toBe('05:30');
    expect(formatCountdown(HOUR - 1)).toBe('59:59');
  });

  it('formats hours and minutes under a day as Nh Nm', () => {
    expect(formatCountdown(HOUR)).toBe('1h 0m');
    expect(formatCountdown(4 * HOUR + 15 * 60_000)).toBe('4h 15m');
    expect(formatCountdown(DAY - 60_000)).toBe('23h 59m');
  });

  it('formats a day or more as Nd Nh', () => {
    expect(formatCountdown(DAY)).toBe('1d 0h');
    expect(formatCountdown(2 * DAY + 4 * HOUR)).toBe('2d 4h');
    expect(formatCountdown(10 * DAY + 23 * HOUR + 59 * 60_000)).toBe('10d 23h');
  });

  it('uses red through 6 hours, amber through 24 hours, then neutral', () => {
    expect(countdownTone(-1)).toBe('red');
    expect(countdownTone(0)).toBe('red');
    expect(countdownTone(6 * HOUR)).toBe('red');
    expect(countdownTone(6 * HOUR + 1)).toBe('amber');
    expect(countdownTone(24 * HOUR)).toBe('amber');
    expect(countdownTone(24 * HOUR + 1)).toBe('neutral');
  });

  it('formats the absolute deadline in SAST', () => {
    expect(formatAbsoluteDeadline('2026-12-25T12:34:00.000Z')).toBe(
      '25 Dec 2026, 14:34 SAST',
    );
    expect(formatAbsoluteDeadline('2026-12-31T23:30:00.000Z')).toBe(
      '1 Jan 2027, 01:30 SAST',
    );
  });

  it('builds a non-live accessible description for a time element', () => {
    const soon = item({ deadlineAt: '2026-12-25T12:34:00.000Z' });
    expect(formatAccessibleDeadline(soon, 5 * 60_000 + 5_000)).toBe(
      'Offer response window: 5 minutes 5 seconds remaining. Deadline 25 Dec 2026, 14:34 SAST.',
    );
    expect(formatAccessibleDeadline(soon, -1)).toBe(
      'Offer response window: overdue, finalising the outcome. Deadline was 25 Dec 2026, 14:34 SAST.',
    );
  });

  it('corrects device skew from serverNow before measuring remaining time', () => {
    const deviceAheadByTwoHours = NOW_MS + 2 * HOUR;
    const offset = serverClockOffsetMs(NOW, deviceAheadByTwoHours);
    const correctedNow = deviceAheadByTwoHours + offset;
    const deadline = new Date(NOW_MS + 90_000).toISOString();
    expect(correctedNow).toBe(NOW_MS);
    expect(remainingMsAt(deadline, correctedNow)).toBe(90_000);
    expect(formatCountdown(remainingMsAt(deadline, correctedNow))).toBe('01:30');
  });
});

describe('sale deadline grouping and sorting', () => {
  it('sorts each group by deadline ascending, overdue first, without mutating input', () => {
    const input = [
      item({ id: 'w-late', needsYou: false, deadlineAt: new Date(NOW_MS + 3 * DAY).toISOString() }),
      item({ id: 'n-late', needsYou: true, deadlineAt: new Date(NOW_MS + 2 * DAY).toISOString() }),
      item({ id: 'w-early', needsYou: false, deadlineAt: new Date(NOW_MS + DAY).toISOString() }),
      item({ id: 'n-overdue', needsYou: true, deadlineAt: new Date(NOW_MS - HOUR).toISOString() }),
      item({ id: 'n-mid', needsYou: true, deadlineAt: new Date(NOW_MS + 4 * HOUR).toISOString() }),
    ];
    const originalOrder = input.map((i) => i.id);

    const grouped = groupSaleDeadlines(input);

    expect(grouped.needsAction.map((i) => i.id)).toEqual(['n-overdue', 'n-mid', 'n-late']);
    expect(grouped.waiting.map((i) => i.id)).toEqual(['w-early', 'w-late']);
    expect(input.map((i) => i.id)).toEqual(originalOrder);
  });
});

describe('normalizeSaleDeadlinesPayload', () => {
  it('accepts all eight known kinds and ignores unknown future kinds', () => {
    const items = SALE_DEADLINE_KINDS.map((kind, index) => ({
      ...item({ id: `d-${index}`, kind }),
    }));
    const unknown = { ...item({ id: 'future' }), kind: 'future_kind' };
    const result = normalizeSaleDeadlinesPayload({
      serverNow: NOW,
      items: [...items, unknown],
    });

    expect(result?.items).toHaveLength(8);
    expect(result?.items.map((i) => i.kind)).toEqual([...SALE_DEADLINE_KINDS]);
    expect(result?.items.some((i) => i.id === 'future')).toBe(false);
  });

  it('rejects a missing/invalid server clock or items array', () => {
    expect(normalizeSaleDeadlinesPayload(null)).toBeNull();
    expect(normalizeSaleDeadlinesPayload({ serverNow: 'not-a-date', items: [] })).toBeNull();
    expect(normalizeSaleDeadlinesPayload({ serverNow: NOW, items: 'nope' })).toBeNull();
    expect(normalizeSaleDeadlinesPayload({ serverNow: NOW })).toBeNull();
  });

  it('drops malformed items instead of crashing the board', () => {
    const result = normalizeSaleDeadlinesPayload({
      serverNow: NOW,
      items: [
        item({ id: 'valid' }),
        { ...item({ id: 'bad-date' }), deadlineAt: 'not-a-date' },
        { ...item({ id: 'bad-action' }), action: { label: 'Go', href: '' } },
        { ...item({ id: 'bad-role' }), viewerRole: 'ADMIN' },
      ],
    });

    expect(result?.items.map((i) => i.id)).toEqual(['valid']);
  });
});
