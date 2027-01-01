jest.mock('web-push', () => ({
  setVapidDetails: jest.fn(),
  sendNotification: jest.fn(),
}));

import { PushDispatchService } from './push-dispatch.service';
import { evaluatePushPolicy } from './push-policy';

const NOW = new Date('2027-01-01T12:00:00.000Z'); // 14:00 SAST

const basePrefs = {
  timezone: 'Africa/Johannesburg',
  quietHoursEnabled: false,
  quietStartMinute: 1320,
  quietEndMinute: 420,
  dailyCap: 6,
  mutedCategories: [] as ('BUYER' | 'SELLER' | 'ACCOUNT')[],
};

const baseSub = {
  id: 'sub1',
  userId: 'u1',
  endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
  p256dh: 'p',
  auth: 'a',
  category: ['BUYER', 'SELLER', 'ACCOUNT'],
  userAgent: null,
  createdAt: new Date('2026-12-01T00:00:00Z'),
  lastUsedAt: null,
};

function delivery(over: Record<string, unknown> = {}) {
  return {
    id: 'd1',
    userId: 'u1',
    subscriptionId: 'sub1',
    notificationId: null,
    kind: 'DIRECT',
    category: 'BUYER',
    title: 'Title',
    body: 'Body',
    url: '/listings/1',
    tag: 'listing:1',
    urgent: false,
    state: 'HELD',
    dueAt: new Date('2027-01-01T11:00:00.000Z'),
    sentAt: null,
    attempts: 0,
    lastError: null,
    clickToken: 'ct1',
    clickedAt: null,
    digestDeliveryId: null,
    createdAt: new Date('2027-01-01T10:00:00.000Z'),
    updatedAt: new Date('2027-01-01T10:00:00.000Z'),
    ...over,
  };
}

interface MakeOver {
  due?: ReturnType<typeof delivery>[];
  prefs?: Partial<typeof basePrefs>;
  subs?: (typeof baseSub)[];
  claims?: Record<string, number>;
  sentCount?: number;
  locale?: string | null;
  notifications?: { id: string; resolvedAt: Date | null }[];
  attempt?: { state: 'SENT' | 'FAILED' | 'PRUNED'; lastError?: string };
}

function makeService(over: MakeOver = {}) {
  const due = over.due ?? [];
  const prefs = { ...basePrefs, ...over.prefs };
  const claims = over.claims ?? {};
  const prisma = {
    pushDelivery: {
      findMany: jest.fn().mockResolvedValue(due),
      updateMany: jest.fn(
        async (args: {
          where?: { id?: string | { in?: string[] }; state?: string };
          data?: { state?: string };
        }) => {
          if (
            args.data?.state === 'PROCESSING' &&
            args.where?.state === 'HELD' &&
            typeof args.where.id === 'string'
          ) {
            return { count: claims[args.where.id] ?? 1 };
          }
          const ids = (args.where?.id as { in?: string[] } | undefined)?.in;
          return { count: Array.isArray(ids) ? ids.length : 1 };
        },
      ),
      create: jest.fn(async (args: { data: Record<string, unknown> }) => ({
        id: 'digest1',
        attempts: 0,
        sentAt: null,
        lastError: null,
        digestDeliveryId: null,
        clickedAt: null,
        createdAt: NOW,
        updatedAt: NOW,
        ...args.data,
      })),
      update: jest.fn().mockResolvedValue({}),
    },
    pushSubscription: {
      findMany: jest.fn().mockResolvedValue(over.subs ?? [baseSub]),
    },
    notification: {
      findMany: jest.fn().mockResolvedValue(over.notifications ?? []),
    },
    user: {
      findMany: jest
        .fn()
        .mockResolvedValue([
          { id: 'u1', preferredLocale: over.locale === undefined ? 'en' : over.locale },
        ]),
    },
  };
  const push = {
    getPreferences: jest.fn().mockResolvedValue(prefs),
    decidePush: jest.fn((input: Parameters<typeof evaluatePushPolicy>[0]) =>
      evaluatePushPolicy(input),
    ),
    countRecentNonUrgentSends: jest
      .fn()
      .mockResolvedValue(over.sentCount ?? 0),
    attemptDelivery: jest
      .fn()
      .mockResolvedValue(over.attempt ?? { state: 'SENT' }),
    buildDeliveryPayload: jest.fn(
      (d: {
        title: string;
        body: string;
        url: string | null;
        tag: string | null;
        clickToken: string;
      }) => ({
        title: d.title,
        body: d.body,
        ...(d.url != null ? { url: d.url } : {}),
        ...(d.tag != null ? { tag: d.tag } : {}),
        clickToken: d.clickToken,
        clickUrl: `https://api.test/api/push/click/${d.clickToken}`,
      }),
    ),
    createClickToken: jest.fn().mockReturnValue('digest-token'),
  };
  const svc = new PushDispatchService(prisma as never, push as never);
  return { svc, prisma, push, prefs };
}

describe('PushDispatchService', () => {
  it('queries only due HELD rows and atomically claims each; a row lost to an overlapping sweep is not dispatched', async () => {
    const { svc, prisma, push } = makeService({
      due: [delivery({ id: 'd1' }), delivery({ id: 'd2' })],
      claims: { d1: 1, d2: 0 },
    });
    const summary = await svc.dispatchDue(NOW);
    expect(prisma.pushDelivery.findMany).toHaveBeenCalledWith({
      where: { state: 'HELD', dueAt: { lte: NOW } },
      orderBy: [{ dueAt: 'asc' }, { createdAt: 'asc' }],
      take: 200,
    });
    expect(prisma.pushDelivery.updateMany).toHaveBeenCalledWith({
      where: { id: 'd1', state: 'HELD' },
      data: { state: 'PROCESSING' },
    });
    expect(prisma.pushDelivery.updateMany).toHaveBeenCalledWith({
      where: { id: 'd2', state: 'HELD' },
      data: { state: 'PROCESSING' },
    });
    expect(summary.claimed).toBe(1);
    expect(push.attemptDelivery).toHaveBeenCalledTimes(1);
    expect(push.attemptDelivery.mock.calls[0][0]).toMatchObject({ id: 'd1' });
  });

  it('returns early when nothing is due', async () => {
    const { svc, prisma, push } = makeService({ due: [] });
    const summary = await svc.dispatchDue(NOW);
    expect(summary).toEqual({
      claimed: 0,
      sent: 0,
      failed: 0,
      pruned: 0,
      skipped: 0,
      held: 0,
      digests: 0,
    });
    expect(prisma.pushDelivery.updateMany).not.toHaveBeenCalled();
    expect(push.attemptDelivery).not.toHaveBeenCalled();
  });

  it('sends a lone due delivery with its original payload (no digest row)', async () => {
    const { svc, prisma, push } = makeService({
      due: [delivery({ id: 'd1', clickToken: 'own-token' })],
    });
    const summary = await svc.dispatchDue(NOW);
    expect(prisma.pushDelivery.create).not.toHaveBeenCalled();
    expect(push.attemptDelivery).toHaveBeenCalledTimes(1);
    expect(push.attemptDelivery).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'd1' }),
      expect.objectContaining({ id: 'sub1' }),
      {
        title: 'Title',
        body: 'Body',
        url: '/listings/1',
        tag: 'listing:1',
        clickToken: 'own-token',
        clickUrl: 'https://api.test/api/push/click/own-token',
      },
      NOW,
    );
    expect(summary).toEqual({
      claimed: 1,
      sent: 1,
      failed: 0,
      pruned: 0,
      skipped: 0,
      held: 0,
      digests: 0,
    });
  });

  it('coalesces multiple due deliveries for the same user+subscription into ONE digest row and links constituents', async () => {
    const { svc, prisma, push } = makeService({
      due: [
        delivery({ id: 'd1', category: 'BUYER', urgent: true }),
        delivery({ id: 'd2', category: 'SELLER', urgent: true }),
        delivery({ id: 'd3', category: 'BUYER', urgent: false }),
      ],
      locale: 'en',
    });
    const summary = await svc.dispatchDue(NOW);
    expect(prisma.pushDelivery.create).toHaveBeenCalledTimes(1);
    const created = prisma.pushDelivery.create.mock.calls[0][0].data;
    expect(created).toMatchObject({
      userId: 'u1',
      subscriptionId: 'sub1',
      notificationId: null,
      kind: 'DIGEST',
      category: 'BUYER', // most common; tie broken by first occurrence
      title: '3 updates while you were away',
      body: 'Tap to see what you missed.',
      url: '/notifications',
      tag: 'digest:u1',
      urgent: false,
      state: 'PROCESSING',
      dueAt: null,
      clickToken: 'digest-token',
    });
    expect(push.attemptDelivery).toHaveBeenCalledTimes(1);
    expect(push.attemptDelivery.mock.calls[0][0]).toMatchObject({
      id: 'digest1',
      kind: 'DIGEST',
    });
    expect(push.attemptDelivery.mock.calls[0][2]).toMatchObject({
      title: '3 updates while you were away',
      url: '/notifications',
      clickToken: 'digest-token',
      clickUrl: 'https://api.test/api/push/click/digest-token',
    });
    expect(prisma.pushDelivery.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['d1', 'd2', 'd3'] }, state: 'PROCESSING' },
      data: {
        state: 'SENT',
        digestDeliveryId: 'digest1',
        sentAt: NOW,
        lastError: null,
      },
    });
    // Digest is one non-urgent send for the cap, even with urgent constituents.
    expect(push.countRecentNonUrgentSends).toHaveBeenCalledTimes(1);
    expect(summary).toEqual({
      claimed: 3,
      sent: 1,
      failed: 0,
      pruned: 0,
      skipped: 0,
      held: 0,
      digests: 1,
    });
  });

  it('uses the Afrikaans digest copy for User.preferredLocale af', async () => {
    const { svc, prisma } = makeService({
      due: [delivery({ id: 'd1' }), delivery({ id: 'd2' })],
      locale: 'af',
    });
    await svc.dispatchDue(NOW);
    expect(prisma.pushDelivery.create.mock.calls[0][0].data).toMatchObject({
      title: '2 opdaterings terwyl jy weg was',
      body: 'Tik om te sien wat jy gemis het.',
      url: '/notifications',
    });
  });

  it('re-checks the cap for the digest as one non-urgent send and re-holds all constituents', async () => {
    const { svc, prisma, push } = makeService({
      due: [
        delivery({ id: 'd1', urgent: true }),
        delivery({ id: 'd2', urgent: true }),
      ],
      sentCount: 6,
    });
    const summary = await svc.dispatchDue(NOW);
    expect(push.countRecentNonUrgentSends).toHaveBeenCalledTimes(1);
    expect(prisma.pushDelivery.create).not.toHaveBeenCalled();
    expect(push.attemptDelivery).not.toHaveBeenCalled();
    expect(prisma.pushDelivery.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['d1', 'd2'] }, state: 'PROCESSING' },
      data: {
        state: 'HELD',
        dueAt: new Date('2027-01-01T22:00:00.000Z'), // next midnight SAST, quiet off
        lastError: 'daily_cap',
      },
    });
    expect(summary).toMatchObject({ claimed: 2, held: 2, sent: 0, digests: 0 });
  });

  it('re-holds a lone non-urgent delivery at the cap', async () => {
    const { svc, prisma, push } = makeService({
      due: [delivery({ id: 'd1', urgent: false })],
      sentCount: 6,
    });
    const summary = await svc.dispatchDue(NOW);
    expect(push.attemptDelivery).not.toHaveBeenCalled();
    expect(prisma.pushDelivery.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['d1'] }, state: 'PROCESSING' },
      data: {
        state: 'HELD',
        dueAt: new Date('2027-01-01T22:00:00.000Z'),
        lastError: 'daily_cap',
      },
    });
    expect(summary).toMatchObject({ claimed: 1, held: 1, sent: 0 });
  });

  it('lets a lone urgent delivery bypass the cap without even counting', async () => {
    const { svc, push } = makeService({
      due: [delivery({ id: 'd1', urgent: true })],
      sentCount: 100,
    });
    const summary = await svc.dispatchDue(NOW);
    expect(push.countRecentNonUrgentSends).not.toHaveBeenCalled();
    expect(push.attemptDelivery).toHaveBeenCalledTimes(1);
    expect(summary).toMatchObject({ claimed: 1, sent: 1, held: 0 });
  });

  it('holds all rows again while the member is in quiet hours', async () => {
    const quietNow = new Date('2027-01-01T21:30:00.000Z'); // 23:30 SAST
    const { svc, prisma, push } = makeService({
      due: [
        delivery({
          id: 'd1',
          urgent: true,
          createdAt: new Date('2027-01-01T20:00:00Z'),
          dueAt: new Date('2027-01-01T21:00:00Z'),
        }),
      ],
      prefs: { quietHoursEnabled: true, quietStartMinute: 1320, quietEndMinute: 420 },
    });
    const summary = await svc.dispatchDue(quietNow);
    expect(push.attemptDelivery).not.toHaveBeenCalled();
    expect(prisma.pushDelivery.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['d1'] }, state: 'PROCESSING' },
      data: {
        state: 'HELD',
        dueAt: new Date('2027-01-02T05:00:00.000Z'),
        lastError: 'quiet_hours',
      },
    });
    expect(summary).toMatchObject({ claimed: 1, held: 1, sent: 0 });
  });

  it('skips stale rows (>24h) and rows whose linked Notification was resolved before dispatch', async () => {
    const { svc, prisma, push } = makeService({
      due: [
        delivery({ id: 'd1', createdAt: new Date('2026-12-31T10:00:00Z') }), // 26h old
        delivery({ id: 'd2', notificationId: 'n2' }),
        delivery({ id: 'd3', notificationId: 'n-missing' }),
      ],
      notifications: [
        { id: 'n2', resolvedAt: new Date('2027-01-01T11:00:00Z') },
      ],
    });
    const summary = await svc.dispatchDue(NOW);
    expect(push.attemptDelivery).not.toHaveBeenCalled();
    expect(prisma.pushDelivery.updateMany).toHaveBeenCalledWith({
      where: { id: 'd1', state: 'PROCESSING' },
      data: { state: 'SKIPPED', lastError: 'stale' },
    });
    expect(prisma.pushDelivery.updateMany).toHaveBeenCalledWith({
      where: { id: 'd2', state: 'PROCESSING' },
      data: { state: 'SKIPPED', lastError: 'notification_resolved' },
    });
    expect(prisma.pushDelivery.updateMany).toHaveBeenCalledWith({
      where: { id: 'd3', state: 'PROCESSING' },
      data: { state: 'SKIPPED', lastError: 'notification_resolved' },
    });
    expect(summary).toMatchObject({ claimed: 3, skipped: 3, sent: 0 });
  });

  it('delivers a held row whose linked Notification is still unresolved and fresh', async () => {
    const { svc, push } = makeService({
      due: [delivery({ id: 'd1', notificationId: 'n1' })],
      notifications: [{ id: 'n1', resolvedAt: null }],
    });
    const summary = await svc.dispatchDue(NOW);
    expect(push.attemptDelivery).toHaveBeenCalledTimes(1);
    expect(summary).toMatchObject({ claimed: 1, sent: 1, skipped: 0 });
  });

  it('re-checks member mutes at dispatch time', async () => {
    const { svc, prisma, push } = makeService({
      due: [delivery({ id: 'd1', category: 'BUYER' })],
      prefs: { mutedCategories: ['BUYER'] },
    });
    const summary = await svc.dispatchDue(NOW);
    expect(push.attemptDelivery).not.toHaveBeenCalled();
    expect(prisma.pushDelivery.updateMany).toHaveBeenCalledWith({
      where: { id: 'd1', state: 'PROCESSING' },
      data: { state: 'SKIPPED', lastError: 'muted_category' },
    });
    expect(summary).toMatchObject({ claimed: 1, skipped: 1, sent: 0 });
  });

  it('skips a row whose device no longer opts into that category', async () => {
    const { svc, prisma, push } = makeService({
      due: [delivery({ id: 'd1', category: 'SELLER' })],
      subs: [{ ...baseSub, category: ['BUYER'] }],
    });
    const summary = await svc.dispatchDue(NOW);
    expect(push.attemptDelivery).not.toHaveBeenCalled();
    expect(prisma.pushDelivery.updateMany).toHaveBeenCalledWith({
      where: { id: 'd1', state: 'PROCESSING' },
      data: { state: 'SKIPPED', lastError: 'subscription_category_disabled' },
    });
    expect(summary).toMatchObject({ claimed: 1, skipped: 1 });
  });

  it('marks rows PRUNED when their subscription no longer exists', async () => {
    const { svc, prisma, push } = makeService({
      due: [delivery({ id: 'd1', subscriptionId: 'gone' })],
      subs: [],
    });
    const summary = await svc.dispatchDue(NOW);
    expect(push.attemptDelivery).not.toHaveBeenCalled();
    expect(prisma.pushDelivery.updateMany).toHaveBeenCalledWith({
      where: { id: 'd1', state: 'PROCESSING' },
      data: { state: 'PRUNED', lastError: 'subscription_missing' },
    });
    expect(summary).toMatchObject({ claimed: 1, pruned: 1 });
  });

  it('marks digest + constituents FAILED with one failed count when the digest send fails', async () => {
    const { svc, prisma } = makeService({
      due: [delivery({ id: 'd1' }), delivery({ id: 'd2' })],
      attempt: { state: 'FAILED', lastError: 'HTTP 500 boom' },
    });
    const summary = await svc.dispatchDue(NOW);
    expect(prisma.pushDelivery.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['d1', 'd2'] }, state: 'PROCESSING' },
      data: {
        state: 'FAILED',
        digestDeliveryId: 'digest1',
        sentAt: null,
        lastError: 'HTTP 500 boom',
      },
    });
    expect(summary).toMatchObject({
      claimed: 2,
      sent: 0,
      failed: 1,
      digests: 0,
    });
  });

  it('does not coalesce deliveries for different subscriptions', async () => {
    const { svc, prisma, push } = makeService({
      due: [
        delivery({ id: 'd1', subscriptionId: 'sub1' }),
        delivery({ id: 'd2', subscriptionId: 'sub2' }),
      ],
      subs: [baseSub, { ...baseSub, id: 'sub2', endpoint: 'https://fcm/def' }],
    });
    const summary = await svc.dispatchDue(NOW);
    expect(prisma.pushDelivery.create).not.toHaveBeenCalled();
    expect(push.attemptDelivery).toHaveBeenCalledTimes(2);
    expect(summary).toMatchObject({ claimed: 2, sent: 2, digests: 0 });
  });
});
