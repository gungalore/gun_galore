jest.mock('meilisearch', () => ({ Meilisearch: class {} }));

import { AdminAnalyticsService } from './admin-analytics.service';
import { AdminAnalyticsController } from './admin.controller';

function makeService() {
  const prisma = {
    pushDelivery: {
      groupBy: jest.fn(),
      count: jest.fn(),
    },
  };
  const svc = new AdminAnalyticsService(prisma as never);
  return { svc, prisma };
}

describe('AdminAnalyticsService.pushPerformance', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2027-01-10T12:00:00.000Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('returns the push performance shape with actual sent messages and a fraction clickRate', async () => {
    const { svc, prisma } = makeService();
    prisma.pushDelivery.groupBy
      .mockResolvedValueOnce([
        { state: 'SENT', _count: { _all: 7 } },
        { state: 'FAILED', _count: { _all: 2 } },
        { state: 'PRUNED', _count: { _all: 1 } },
      ])
      .mockResolvedValueOnce([
        { category: 'BUYER', _count: { _all: 4 } },
        { category: 'SELLER', _count: { _all: 2 } },
      ])
      .mockResolvedValueOnce([{ category: 'BUYER', _count: { _all: 2 } }]);
    prisma.pushDelivery.count
      .mockResolvedValueOnce(3) // digests
      .mockResolvedValueOnce(4) // clicks
      .mockResolvedValueOnce(9); // held

    const out = await svc.pushPerformance('7d');
    expect(out).toEqual({
      sent: 7,
      failed: 2,
      pruned: 1,
      held: 9,
      digests: 3,
      clicks: 4,
      clickRate: 0.5714,
      byCategory: [
        { category: 'BUYER', sent: 4, clicks: 2 },
        { category: 'SELLER', sent: 2, clicks: 0 },
        { category: 'ACCOUNT', sent: 0, clicks: 0 },
      ],
    });

    const from = new Date('2027-01-03T12:00:00.000Z');
    const to = new Date('2027-01-10T12:00:00.000Z');
    // sent/failed/pruned: digest constituents excluded; period on createdAt.
    expect(prisma.pushDelivery.groupBy).toHaveBeenNthCalledWith(1, {
      by: ['state'],
      where: {
        digestDeliveryId: null,
        createdAt: { gte: from, lt: to },
        state: { in: ['SENT', 'FAILED', 'PRUNED'] },
      },
      _count: { _all: true },
    });
    // digests are SENT DIGEST rows in the period.
    expect(prisma.pushDelivery.count).toHaveBeenNthCalledWith(1, {
      where: {
        kind: 'DIGEST',
        state: 'SENT',
        digestDeliveryId: null,
        createdAt: { gte: from, lt: to },
      },
    });
    // clicks = rows created in the period with clickedAt set.
    expect(prisma.pushDelivery.count).toHaveBeenNthCalledWith(2, {
      where: { clickedAt: { not: null }, createdAt: { gte: from, lt: to } },
    });
    // held = current HELD queue depth (all-time).
    expect(prisma.pushDelivery.count).toHaveBeenNthCalledWith(3, {
      where: { state: 'HELD' },
    });
    // byCategory sent: non-digest SENT rows only.
    expect(prisma.pushDelivery.groupBy).toHaveBeenNthCalledWith(2, {
      by: ['category'],
      where: {
        state: 'SENT',
        kind: { not: 'DIGEST' },
        digestDeliveryId: null,
        createdAt: { gte: from, lt: to },
      },
      _count: { _all: true },
    });
    // byCategory clicks: clicked rows within that same non-digest SENT set.
    expect(prisma.pushDelivery.groupBy).toHaveBeenNthCalledWith(3, {
      by: ['category'],
      where: {
        state: 'SENT',
        kind: { not: 'DIGEST' },
        digestDeliveryId: null,
        clickedAt: { not: null },
        createdAt: { gte: from, lt: to },
      },
      _count: { _all: true },
    });
  });

  it('uses a 30d window, zero-fills categories and avoids divide-by-zero', async () => {
    const { svc, prisma } = makeService();
    prisma.pushDelivery.groupBy
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);
    prisma.pushDelivery.count
      .mockResolvedValueOnce(0)
      .mockResolvedValueOnce(0)
      .mockResolvedValueOnce(0);

    const out = await svc.pushPerformance('30d');
    expect(out).toEqual({
      sent: 0,
      failed: 0,
      pruned: 0,
      held: 0,
      digests: 0,
      clicks: 0,
      clickRate: 0,
      byCategory: [
        { category: 'BUYER', sent: 0, clicks: 0 },
        { category: 'SELLER', sent: 0, clicks: 0 },
        { category: 'ACCOUNT', sent: 0, clicks: 0 },
      ],
    });
    expect(prisma.pushDelivery.groupBy.mock.calls[0][0].where.createdAt).toEqual({
      gte: new Date('2026-12-11T12:00:00.000Z'),
      lt: new Date('2027-01-10T12:00:00.000Z'),
    });
  });
});

describe('AdminAnalyticsController.pushPerformance period mapping', () => {
  it('accepts 7d / 30d and falls back to 30d for anything else', () => {
    const analytics = { pushPerformance: jest.fn() };
    const controller = new AdminAnalyticsController(
      analytics as never,
      {} as never,
    );
    controller.pushPerformance('7d');
    expect(analytics.pushPerformance).toHaveBeenLastCalledWith('7d');
    controller.pushPerformance('30d');
    expect(analytics.pushPerformance).toHaveBeenLastCalledWith('30d');
    controller.pushPerformance('90d');
    expect(analytics.pushPerformance).toHaveBeenLastCalledWith('30d');
    controller.pushPerformance(undefined);
    expect(analytics.pushPerformance).toHaveBeenLastCalledWith('30d');
  });
});
