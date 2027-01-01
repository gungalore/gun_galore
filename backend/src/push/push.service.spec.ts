jest.mock('web-push', () => ({
  setVapidDetails: jest.fn(),
  sendNotification: jest.fn(),
}));

import { BadRequestException } from '@nestjs/common';
import * as webpush from 'web-push';
import { PushService, PushPreferencesView } from './push.service';

const prefRow = {
  id: 'pref1',
  userId: 'u1',
  timezone: 'Africa/Johannesburg',
  quietHoursEnabled: false,
  quietStartMinute: 1320,
  quietEndMinute: 420,
  dailyCap: 6,
  mutedCategories: [],
  createdAt: new Date('2027-01-01T00:00:00Z'),
  updatedAt: new Date('2027-01-01T00:00:00Z'),
};

const sub = {
  id: 'sub1',
  userId: 'u1',
  endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
  p256dh: 'p256dh',
  auth: 'auth',
  category: ['BUYER', 'SELLER', 'ACCOUNT'],
};

function makePrisma() {
  let seq = 0;
  return {
    user: {
      findUnique: jest.fn().mockResolvedValue({ id: 'u1' }),
    },
    pushSubscription: {
      upsert: jest.fn().mockResolvedValue({}),
      findMany: jest.fn().mockResolvedValue([sub]),
      count: jest.fn().mockResolvedValue(1),
      delete: jest.fn().mockResolvedValue({}),
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      update: jest.fn().mockResolvedValue({}),
    },
    pushPreference: {
      upsert: jest.fn(async (args: { create: Record<string, unknown>; update: Record<string, unknown> }) => ({
        ...prefRow,
        ...args.create,
        ...args.update,
      })),
    },
    pushDelivery: {
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn(
        async (args: { data: Record<string, unknown> }) => ({
          id: `del${++seq}`,
          attempts: 0,
          sentAt: null,
          lastError: null,
          digestDeliveryId: null,
          clickedAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...args.data,
        }),
      ),
      update: jest.fn().mockResolvedValue({}),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findMany: jest.fn().mockResolvedValue([]),
    },
  };
}

function makeService(over: Partial<PushPreferencesView> = {}) {
  const prisma = makePrisma();
  prisma.pushPreference.upsert.mockImplementation(async (args: any) => ({
    ...prefRow,
    ...args.create,
    ...args.update,
    ...over,
  }));
  const svc = new PushService(prisma as never);
  process.env.VAPID_PUBLIC_KEY = 'test-public-key';
  process.env.VAPID_PRIVATE_KEY = 'test-private-key';
  svc.onModuleInit();
  return { svc, prisma };
}

const payload = {
  title: 'Title',
  body: 'Body',
  url: '/listings/1',
  tag: 'listing:1',
};

beforeEach(() => {
  jest.clearAllMocks();
  (webpush.sendNotification as jest.Mock).mockResolvedValue({});
});

afterEach(() => {
  jest.useRealTimers();
  delete process.env.VAPID_PUBLIC_KEY;
  delete process.env.VAPID_PRIVATE_KEY;
  delete process.env.PUBLIC_API_URL;
  delete process.env.FRONTEND_URL;
});

describe('PushService preferences', () => {
  it('getPreferences get-or-creates with product defaults and returns the public shape', async () => {
    const { svc, prisma } = makeService();
    const out = await svc.getPreferences('u1');
    expect(prisma.pushPreference.upsert).toHaveBeenCalledWith({
      where: { userId: 'u1' },
      create: {
        userId: 'u1',
        timezone: 'Africa/Johannesburg',
        quietHoursEnabled: true,
        quietStartMinute: 1320,
        quietEndMinute: 420,
        dailyCap: 6,
        mutedCategories: [],
      },
      update: {},
    });
    expect(out).toEqual({
      timezone: 'Africa/Johannesburg',
      quietHoursEnabled: true,
      quietStartMinute: 1320,
      quietEndMinute: 420,
      dailyCap: 6,
      mutedCategories: [],
    });
    expect(Object.keys(out).sort()).toEqual(
      [
        'dailyCap',
        'mutedCategories',
        'quietEndMinute',
        'quietHoursEnabled',
        'quietStartMinute',
        'timezone',
      ].sort(),
    );
  });

  it('updatePreferences applies a full/partial patch, dedupes categories and returns the saved shape', async () => {
    const { svc, prisma } = makeService();
    const out = await svc.updatePreferences('u1', {
      timezone: 'Europe/London',
      quietHoursEnabled: true,
      quietStartMinute: 60,
      quietEndMinute: 360,
      dailyCap: 3,
      mutedCategories: ['BUYER', 'BUYER', 'ACCOUNT'],
    });
    expect(prisma.pushPreference.upsert).toHaveBeenCalledWith({
      where: { userId: 'u1' },
      create: expect.objectContaining({
        userId: 'u1',
        timezone: 'Europe/London',
        quietStartMinute: 60,
        dailyCap: 3,
        mutedCategories: ['BUYER', 'ACCOUNT'],
      }),
      update: {
        timezone: 'Europe/London',
        quietHoursEnabled: true,
        quietStartMinute: 60,
        quietEndMinute: 360,
        dailyCap: 3,
        mutedCategories: ['BUYER', 'ACCOUNT'],
      },
    });
    expect(out).toMatchObject({
      timezone: 'Europe/London',
      mutedCategories: ['BUYER', 'ACCOUNT'],
      dailyCap: 3,
    });

    await svc.updatePreferences('u1', { dailyCap: 9 });
    expect(prisma.pushPreference.upsert.mock.calls[1][0].update).toEqual({
      dailyCap: 9,
    });
  });

  it('updatePreferences rejects invalid timezone, minutes, cap and categories', async () => {
    const { svc, prisma } = makeService();
    await expect(
      svc.updatePreferences('u1', { timezone: 'Mars/Olympus' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      svc.updatePreferences('u1', { quietStartMinute: 1440 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      svc.updatePreferences('u1', { quietEndMinute: 1.5 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      svc.updatePreferences('u1', { dailyCap: -1 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      svc.updatePreferences('u1', {
        mutedCategories: ['OTHER' as never],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.pushPreference.upsert).not.toHaveBeenCalled();
  });
});

describe('PushService.subscribe timezone', () => {
  it('rejects a bad timezone before touching the database', async () => {
    const { svc, prisma } = makeService();
    await expect(
      svc.subscribe('u1', {
        endpoint: 'https://push.example/e',
        p256dh: 'p',
        auth: 'a',
        timezone: 'Not/AZone',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
    expect(prisma.pushSubscription.upsert).not.toHaveBeenCalled();
  });

  it('upserts the preference timezone when provided', async () => {
    const { svc, prisma } = makeService();
    await svc.subscribe('u1', {
      endpoint: 'https://push.example/e',
      p256dh: 'p',
      auth: 'a',
      timezone: 'Europe/London',
    });
    expect(prisma.pushSubscription.upsert).toHaveBeenCalledTimes(1);
    expect(prisma.pushPreference.upsert).toHaveBeenCalledWith({
      where: { userId: 'u1' },
      create: expect.objectContaining({
        userId: 'u1',
        timezone: 'Europe/London',
        quietHoursEnabled: true,
        quietStartMinute: 1320,
        quietEndMinute: 420,
        dailyCap: 6,
        mutedCategories: [],
      }),
      update: { timezone: 'Europe/London' },
    });
  });

  it('keeps backwards compatibility when timezone is omitted (SW resubscribe flow)', async () => {
    const { svc, prisma } = makeService();
    const res = await svc.subscribe('u1', {
      endpoint: 'https://push.example/e',
      p256dh: 'p',
      auth: 'a',
    });
    expect(res).toEqual({ subscribed: true });
    expect(prisma.pushSubscription.upsert).toHaveBeenCalledTimes(1);
    expect(prisma.pushPreference.upsert).not.toHaveBeenCalled();
  });
});

describe('PushService policy gate', () => {
  it('mutes a category: records one SKIPPED delivery, sends nothing, does not alter subscription reachability', async () => {
    const { svc, prisma } = makeService({ mutedCategories: ['BUYER'] });
    const sent = await svc.sendToUser('u1', 'BUYER', payload, {
      urgent: true,
      notificationId: 'n1',
      kind: 'NOTIFICATION',
    });
    expect(sent).toBe(0);
    expect(prisma.pushDelivery.create).toHaveBeenCalledTimes(1);
    expect(prisma.pushDelivery.create.mock.calls[0][0].data).toMatchObject({
      userId: 'u1',
      subscriptionId: null,
      notificationId: 'n1',
      kind: 'NOTIFICATION',
      category: 'BUYER',
      title: 'Title',
      urgent: true,
      state: 'SKIPPED',
      lastError: 'muted_category',
    });
    expect(prisma.pushSubscription.findMany).not.toHaveBeenCalled();
    expect(webpush.sendNotification).not.toHaveBeenCalled();
    // SMS fallback still sees the real subscription category.
    expect(await svc.hasActiveSubscription('u1', 'BUYER')).toBe(true);
    expect(prisma.pushSubscription.count).toHaveBeenCalledWith({
      where: { userId: 'u1', category: { has: 'BUYER' } },
    });
  });

  it('holds every push (including urgent) during quiet hours with dueAt at the next local quiet end', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2027-01-01T21:30:00.000Z')); // 23:30 SAST
    const { svc, prisma } = makeService({
      quietHoursEnabled: true,
      quietStartMinute: 1320,
      quietEndMinute: 420,
    });
    prisma.pushSubscription.findMany.mockResolvedValue([
      sub,
      { ...sub, id: 'sub2', endpoint: 'https://fcm.googleapis.com/fcm/send/def' },
    ]);
    const sent = await svc.sendToUser('u1', 'BUYER', payload, {
      urgent: true,
      kind: 'DIRECT',
    });
    expect(sent).toBe(0);
    expect(webpush.sendNotification).not.toHaveBeenCalled();
    expect(prisma.pushDelivery.create).toHaveBeenCalledTimes(2);
    for (const call of prisma.pushDelivery.create.mock.calls) {
      expect(call[0].data).toMatchObject({
        userId: 'u1',
        state: 'HELD',
        urgent: true,
        dueAt: new Date('2027-01-02T05:00:00.000Z'),
      });
      expect(call[0].data.clickToken).toEqual(expect.any(String));
    }
  });

  it('holds non-urgent pushes at the cap, but lets urgent action-required pushes bypass it', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2027-01-01T12:00:00.000Z')); // 14:00 SAST
    const { svc, prisma } = makeService({
      quietHoursEnabled: false,
      dailyCap: 6,
    });
    prisma.pushDelivery.count.mockResolvedValue(6);

    const held = await svc.sendToUser('u1', 'BUYER', payload, {
      urgent: false,
      kind: 'DIRECT',
    });
    expect(held).toBe(0);
    expect(webpush.sendNotification).not.toHaveBeenCalled();
    expect(prisma.pushDelivery.create).toHaveBeenCalledTimes(1);
    expect(prisma.pushDelivery.create.mock.calls[0][0].data).toMatchObject({
      state: 'HELD',
      urgent: false,
      dueAt: new Date('2027-01-01T22:00:00.000Z'), // next midnight SAST, not quiet
    });

    const sent = await svc.sendToUser('u1', 'BUYER', payload, {
      urgent: true,
      kind: 'DIRECT',
    });
    expect(sent).toBe(1);
    expect(webpush.sendNotification).toHaveBeenCalledTimes(1);
  });

  it('sends immediately when allowed, with flat click tracking fields and preserved TTL/tag mechanics', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2027-01-01T12:00:00.000Z'));
    process.env.PUBLIC_API_URL = 'https://api.example.test/api/';
    const { svc, prisma } = makeService({
      quietHoursEnabled: false,
      dailyCap: 6,
    });
    prisma.pushSubscription.findMany.mockResolvedValue([sub]);
    const sent = await svc.sendToUser('u1', 'BUYER', payload, {
      urgent: false,
      notificationId: 'n1',
      kind: 'NOTIFICATION',
    });
    expect(sent).toBe(1);
    expect(prisma.pushDelivery.create.mock.calls[0][0].data).toMatchObject({
      userId: 'u1',
      subscriptionId: 'sub1',
      notificationId: 'n1',
      kind: 'NOTIFICATION',
      state: 'PROCESSING',
      urgent: false,
      dueAt: new Date('2027-01-01T12:00:00.000Z'),
    });
    const created = prisma.pushDelivery.create.mock.results[0].value;
    const token = (await created).clickToken;
    expect(webpush.sendNotification).toHaveBeenCalledTimes(1);
    const [target, json, opts] = (webpush.sendNotification as jest.Mock).mock
      .calls[0];
    expect(target).toEqual({
      endpoint: sub.endpoint,
      keys: { p256dh: sub.p256dh, auth: sub.auth },
    });
    const body = JSON.parse(json);
    expect(body).toEqual({
      title: 'Title',
      body: 'Body',
      url: '/listings/1',
      tag: 'listing:1',
      clickToken: token,
      clickUrl: `https://api.example.test/api/push/click/${token}`,
    });
    expect(opts.TTL).toBe(60 * 60 * 24);
    expect(prisma.pushDelivery.update).toHaveBeenCalledWith({
      where: { id: 'del1' },
      data: expect.objectContaining({
        state: 'SENT',
        attempts: { increment: 1 },
        lastError: null,
        sentAt: new Date('2027-01-01T12:00:00.000Z'),
      }),
    });
    expect(prisma.pushSubscription.update).toHaveBeenCalledWith({
      where: { id: 'sub1' },
      data: { lastUsedAt: new Date('2027-01-01T12:00:00.000Z') },
    });
  });

  it('prunes the subscription on 404/410 and records PRUNED', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2027-01-01T12:00:00.000Z'));
    const { svc, prisma } = makeService({ quietHoursEnabled: false });
    prisma.pushSubscription.findMany.mockResolvedValue([sub]);
    (webpush.sendNotification as jest.Mock).mockRejectedValue({
      statusCode: 410,
      message: 'Gone',
    });
    const sent = await svc.sendToUser('u1', 'BUYER', payload, {
      urgent: true,
      kind: 'DIRECT',
    });
    expect(sent).toBe(0);
    expect(prisma.pushSubscription.delete).toHaveBeenCalledWith({
      where: { id: 'sub1' },
    });
    expect(prisma.pushDelivery.update).toHaveBeenCalledWith({
      where: { id: 'del1' },
      data: expect.objectContaining({
        state: 'PRUNED',
        lastError: 'HTTP 410',
        attempts: { increment: 1 },
      }),
    });
  });

  it('records FAILED with lastError for a non-prune web-push error', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2027-01-01T12:00:00.000Z'));
    const { svc, prisma } = makeService({ quietHoursEnabled: false });
    prisma.pushSubscription.findMany.mockResolvedValue([sub]);
    (webpush.sendNotification as jest.Mock).mockRejectedValue({
      statusCode: 500,
      code: 'ECONNRESET',
      message: 'boom',
    });
    const sent = await svc.sendToUser('u1', 'BUYER', payload, {
      urgent: true,
      kind: 'DIRECT',
    });
    expect(sent).toBe(0);
    expect(prisma.pushSubscription.delete).not.toHaveBeenCalled();
    expect(prisma.pushDelivery.update).toHaveBeenCalledWith({
      where: { id: 'del1' },
      data: expect.objectContaining({
        state: 'FAILED',
        lastError: expect.stringContaining('HTTP 500'),
        attempts: { increment: 1 },
      }),
    });
  });
});

describe('PushService clicks and payload helpers', () => {
  it('recordClick stamps clickedAt only while it is null (idempotent) and swallows unknown tokens', async () => {
    const { svc, prisma } = makeService();
    prisma.pushDelivery.updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 })
      .mockResolvedValueOnce({ count: 0 });
    await svc.recordClick('tok');
    await svc.recordClick('tok');
    await svc.recordClick('unknown-token');
    expect(prisma.pushDelivery.updateMany).toHaveBeenCalledTimes(3);
    for (const call of prisma.pushDelivery.updateMany.mock.calls) {
      expect(call[0].where).toEqual({
        clickToken: expect.any(String),
        clickedAt: null,
      });
      expect(call[0].data.clickedAt).toBeInstanceOf(Date);
    }
    expect(prisma.pushDelivery.updateMany.mock.calls[0][0].where.clickToken).toBe(
      'tok',
    );
    expect(
      prisma.pushDelivery.updateMany.mock.calls[2][0].where.clickToken,
    ).toBe('unknown-token');
  });

  it('recordClick never throws on a DB error', async () => {
    const { svc, prisma } = makeService();
    prisma.pushDelivery.updateMany.mockRejectedValue(new Error('db down'));
    await expect(svc.recordClick('tok')).resolves.toBeUndefined();
  });

  it('derives the absolute click URL from PUBLIC_API_URL, then FRONTEND_URL, then localhost', () => {
    const { svc } = makeService();
    process.env.PUBLIC_API_URL = 'https://api.example.test/api/';
    expect(svc.buildClickUrl('abc')).toBe(
      'https://api.example.test/api/push/click/abc',
    );
    delete process.env.PUBLIC_API_URL;
    process.env.FRONTEND_URL = 'https://app.example.test/';
    expect(svc.buildClickUrl('abc')).toBe(
      'https://app.example.test/api/push/click/abc',
    );
    delete process.env.FRONTEND_URL;
    expect(svc.buildClickUrl('abc')).toBe(
      'http://localhost:3000/api/push/click/abc',
    );
  });

  it('buildDeliveryPayload keeps click fields at the top level', () => {
    const { svc } = makeService();
    const out = svc.buildDeliveryPayload({
      title: 'T',
      body: 'B',
      url: null,
      tag: null,
      clickToken: 'tok',
    });
    expect(out).toEqual({
      title: 'T',
      body: 'B',
      clickToken: 'tok',
      clickUrl: expect.stringMatching(/\/push\/click\/tok$/),
    });
  });

  it('countRecentNonUrgentSends counts SENT non-urgent non-digest-constituent rows in the trailing 24h', async () => {
    const { svc, prisma } = makeService();
    const at = new Date('2027-01-02T12:00:00.000Z');
    await svc.countRecentNonUrgentSends('u1', at);
    expect(prisma.pushDelivery.count).toHaveBeenCalledWith({
      where: {
        userId: 'u1',
        state: 'SENT',
        urgent: false,
        digestDeliveryId: null,
        sentAt: {
          gte: new Date('2027-01-01T12:00:00.000Z'),
          lte: at,
        },
      },
    });
  });
});

describe('PushService.broadcast', () => {
  it('routes broadcasts through the same per-user policy gate (non-urgent)', async () => {
    const { svc, prisma } = makeService({ quietHoursEnabled: false });
    prisma.pushSubscription.findMany.mockResolvedValue([
      { userId: 'u1' },
      { userId: 'u2' },
    ]);
    const gate = jest.spyOn(svc, 'sendToUser').mockResolvedValue(1);
    const sent = await svc.broadcast('SELLER', payload);
    expect(sent).toBe(2);
    expect(gate).toHaveBeenCalledTimes(2);
    expect(gate).toHaveBeenNthCalledWith(1, 'u1', 'SELLER', payload, {
      urgent: false,
      kind: 'DIRECT',
    });
    expect(gate).toHaveBeenNthCalledWith(2, 'u2', 'SELLER', payload, {
      urgent: false,
      kind: 'DIRECT',
    });
  });
});
