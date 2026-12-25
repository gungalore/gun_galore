import { describe, expect, it } from 'vitest';
import {
  buildOrderTimeline,
  buyerDisplayName,
  listingThumbnailUrl,
  orderGatewayRefs,
  orderReportTitle,
} from './order-report';
import {
  formatAuditValue,
  hasFractionalRands,
  shortId,
  sortByDateAscending,
  statusLabel,
  statusTone,
} from './report-kit';

describe('order report helpers', () => {
  it('prefers the order reference and falls back to the record id', () => {
    expect(
      orderReportTitle({ id: 'ord_1', orderReference: 'GG-ORD-000123' }),
    ).toBe('GG-ORD-000123');
    expect(orderReportTitle({ id: 'ord_1', orderReference: '   ' })).toBe('ord_1');
    expect(orderReportTitle({ id: 'ord_1', orderReference: null })).toBe('ord_1');
  });

  it('reads a buyer name only when the dossier returned one', () => {
    expect(buyerDisplayName({ username: 'buyer' })).toBeNull();
    expect(
      buyerDisplayName({ firstName: 'Ada', lastName: 'Lovelace' }),
    ).toBe('Ada Lovelace');
    expect(
      buyerDisplayName({ name: 'Ada Lovelace', firstName: 'Other' }),
    ).toBe('Ada Lovelace');
    expect(buyerDisplayName(null)).toBeNull();
  });

  it('prefers the cover scalar, then the primary image, then the first image', () => {
    expect(
      listingThumbnailUrl({
        thumbnailUrl: 'https://cdn.test/cover.jpg',
        images: [{ url: 'https://cdn.test/other.jpg' }],
      }),
    ).toBe('https://cdn.test/cover.jpg');
    expect(
      listingThumbnailUrl({
        thumbnailUrl: null,
        images: [
          { url: 'https://cdn.test/a.jpg' },
          { url: 'https://cdn.test/b.jpg', isPrimary: true },
        ],
      }),
    ).toBe('https://cdn.test/b.jpg');
    expect(
      listingThumbnailUrl({ images: [{ url: 'https://cdn.test/a.jpg' }] }),
    ).toBe('https://cdn.test/a.jpg');
    expect(listingThumbnailUrl(null)).toBeNull();
  });

  it('lists only the gateway references actually returned', () => {
    expect(
      orderGatewayRefs({
        gatewayCheckoutId: 'chk_1',
        gatewayPaymentId: null,
        gatewayMerchantRef: 'mer_1',
        gatewayResultCode: '0000',
      }),
    ).toEqual([
      { label: 'Gateway checkout ID', value: 'chk_1' },
      { label: 'Gateway merchant reference', value: 'mer_1' },
      { label: 'Gateway result code', value: '0000' },
    ]);
    expect(orderGatewayRefs({})).toEqual([]);
  });

  it('builds a chronological timeline only from returned dates and marks deadlines', () => {
    const timeline = buildOrderTimeline({
      createdAt: '2026-12-01T08:00:00.000Z',
      paidAt: '2026-12-01T08:05:00.000Z',
      manualPayByAt: '2026-12-01T09:00:00.000Z',
      paymentAttemptExpiresAt: null,
      updatedAt: '2026-12-01T08:06:00.000Z',
      manualDetectedAt: null,
      manualCancelledAt: null,
      cancelledAt: null,
    });
    expect(timeline.events.map((event) => [event.label, event.kind, event.at])).toEqual([
      ['Order created', 'event', '2026-12-01T08:00:00.000Z'],
      ['Paid', 'event', '2026-12-01T08:05:00.000Z'],
      ['Last updated', 'event', '2026-12-01T08:06:00.000Z'],
      ['Manual pay-by', 'deadline', '2026-12-01T09:00:00.000Z'],
    ]);
    expect(timeline.missing).toEqual([
      'Manual payment detected',
      'Manual payment window cancelled',
      'Order cancelled',
    ]);
  });

  it('reports no invented events when timestamps or values are absent', () => {
    const timeline = buildOrderTimeline({});
    expect(timeline.events).toEqual([]);
    expect(timeline.missing).toContain('Paid');
    expect(timeline.missing).toContain('Order created');
    expect(timeline.missing).toContain('Last updated');
  });

  it('ignores unreadable timestamps rather than showing them on the timeline', () => {
    const timeline = buildOrderTimeline({
      createdAt: 'not-a-date',
      paymentAttemptExpiresAt: '2026-12-01T09:00:00.000Z',
    });
    expect(timeline.events).toHaveLength(1);
    expect(timeline.events[0]).toMatchObject({
      key: 'paymentAttemptExpiresAt',
      kind: 'deadline',
    });
    expect(timeline.missing).toContain('Order created');
  });
});

describe('shared report helpers', () => {
  it('flags fractional rand amounts so formatRand cannot hide cents', () => {
    expect(hasFractionalRands(12_345)).toBe(true);
    expect(hasFractionalRands(12_300)).toBe(false);
    expect(hasFractionalRands(undefined)).toBe(false);
    expect(hasFractionalRands(Number.NaN)).toBe(false);
  });

  it('shortens long ids without changing short ones', () => {
    expect(shortId('abcdefghijklmnop', 8)).toBe('abcdefgh…');
    expect(shortId('abc')).toBe('abc');
    expect(shortId(null)).toBe('—');
    expect(shortId('  ')).toBe('—');
  });

  it('formats audit values in full, including null and objects', () => {
    expect(formatAuditValue(null)).toBe('null');
    expect(formatAuditValue(undefined)).toBe('—');
    expect(formatAuditValue('')).toBe('(empty string)');
    expect(formatAuditValue('paid')).toBe('paid');
    expect(formatAuditValue(0)).toBe('0');
    expect(formatAuditValue(false)).toBe('false');
    expect(formatAuditValue({ from: 'HELD', to: 'RELEASED' })).toBe(
      '{\n  "from": "HELD",\n  "to": "RELEASED"\n}',
    );
    expect(formatAuditValue([1, 2])).toBe('[\n  1,\n  2\n]');
  });

  it('sorts dated rows ascending and leaves unreadable rows last in their original order', () => {
    const rows = [
      { id: 'undated-a', at: null },
      { id: 'second', at: '2026-01-02T00:00:00.000Z' },
      { id: 'first', at: '2026-01-01T00:00:00.000Z' },
      { id: 'undated-b', at: 'not-a-date' },
      { id: 'second-tie', at: '2026-01-02T00:00:00.000Z' },
    ];
    expect(
      sortByDateAscending(rows, (row) => row.at).map((row) => row.id),
    ).toEqual(['first', 'second', 'second-tie', 'undated-a', 'undated-b']);
  });

  it('keeps status tones conservative and readable', () => {
    expect(statusTone('HELD')).toBe('cyan');
    expect(statusTone('PENDING_ADMIN_VERIFICATION')).toBe('amber');
    expect(statusTone('DELIVERY_FAILED')).toBe('red');
    expect(statusTone('REFUNDED')).toBe('purple');
    expect(statusTone('DELIVERED')).toBe('green');
    expect(statusTone('SOMETHING_NEW')).toBe('muted');
    expect(statusTone(null)).toBe('muted');
    expect(statusLabel('AWAITING_PAYMENT')).toBe('AWAITING PAYMENT');
    expect(statusLabel(null, 'STATUS NOT RECORDED')).toBe('STATUS NOT RECORDED');
  });
});
