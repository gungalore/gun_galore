import { NotificationsService } from './notifications.service';

function makeService(pushOverrides: Record<string, jest.Mock> = {}) {
  const prisma = {
    notification: { create: jest.fn().mockResolvedValue({ id: 'n1' }) },
  };
  const push = {
    sendToUser: jest.fn().mockResolvedValue(1),
    isReady: jest.fn().mockReturnValue(true),
    hasActiveSubscription: jest.fn().mockResolvedValue(true),
    ...pushOverrides,
  };
  const svc = new NotificationsService(
    {} as never,
    prisma as never,
    push as never,
    {} as never,
  );
  const sendSms = jest
    .spyOn(
      svc as unknown as {
        sendSms: (...args: unknown[]) => Promise<void>;
      },
      'sendSms',
    )
    .mockResolvedValue(undefined);
  return { svc, prisma, push, sendSms };
}

const baseOpts = {
  userId: 'u1',
  category: 'BUYER' as const,
  type: 'offer_received',
  title: 'New offer',
  body: 'You have an offer',
  url: '/offers/1',
  linkedType: 'offer' as const,
  linkedId: 'o1',
};

describe('NotificationsService.persist → PushService policy gate', () => {
  it('passes the new notification id and marks action-required (!dismissible) pushes urgent', async () => {
    const { svc, prisma, push } = makeService();
    const id = await svc.persist(baseOpts);
    expect(id).toBe('n1');
    expect(prisma.notification.create).toHaveBeenCalledTimes(1);
    expect(push.sendToUser).toHaveBeenCalledWith(
      'u1',
      'BUYER',
      {
        title: 'New offer',
        body: 'You have an offer',
        url: '/offers/1',
        tag: 'offer:o1',
      },
      { urgent: true, notificationId: 'n1', kind: 'NOTIFICATION' },
    );
  });

  it('treats a dismissible forcePush notification as non-urgent and still links the id', async () => {
    const { svc, push } = makeService();
    await svc.persist({ ...baseOpts, dismissible: true, forcePush: true });
    expect(push.sendToUser).toHaveBeenCalledWith(
      'u1',
      'BUYER',
      expect.any(Object),
      { urgent: false, notificationId: 'n1', kind: 'NOTIFICATION' },
    );
  });

  it('does not push a plain dismissible notification (in-app row only)', async () => {
    const { svc, push } = makeService();
    const id = await svc.persist({ ...baseOpts, dismissible: true });
    expect(id).toBe('n1');
    expect(push.sendToUser).not.toHaveBeenCalled();
  });

  it('does not push when the inbox row could not be created', async () => {
    const { svc, prisma, push } = makeService();
    prisma.notification.create.mockRejectedValue(new Error('db down'));
    await expect(svc.persist(baseOpts)).resolves.toBeNull();
    expect(push.sendToUser).not.toHaveBeenCalled();
  });
});

describe('confirm-receipt reminder push policy', () => {
  const reminder = {
    transactionId: 'tx1',
    buyerId: 'b1',
    buyerEmail: 'buyer@example.test',
    buyerName: 'Buyer',
    buyerPhone: '+27820000000',
    listingTitle: 'Rifle',
    pushEnabled: true,
    appInstalled: true,
  };

  it('passes explicit urgent DIRECT options to the push gate', async () => {
    const { svc, push } = makeService();
    await svc.confirmReceiptFirstReminder(reminder);
    expect(push.sendToUser).toHaveBeenCalledWith(
      'b1',
      'BUYER',
      {
        title: 'Delivered — confirm receipt',
        body: expect.stringContaining('was delivered'),
        url: '/transactions/tx1',
        tag: 'transaction:tx1',
      },
      { urgent: true, kind: 'DIRECT' },
    );
  });

  it('never falls back to SMS just because the push was held/muted (send returned 0)', async () => {
    // A muted/quiet/capped push comes back as 0 sent; the SMS fallback decision
    // is pushEnabled + appInstalled only, so no fallback SMS is triggered.
    const { svc, push, sendSms } = makeService({
      sendToUser: jest.fn().mockResolvedValue(0),
    });
    await svc.confirmReceiptFirstReminder(reminder);
    expect(push.sendToUser).toHaveBeenCalledTimes(1);
    expect(sendSms).not.toHaveBeenCalled();
  });

  it('keeps the pre-existing SMS fallback when push is unavailable', async () => {
    const { svc, push, sendSms } = makeService();
    await svc.confirmReceiptFirstReminder({
      ...reminder,
      pushEnabled: false,
      appInstalled: false,
    });
    expect(push.sendToUser).not.toHaveBeenCalled();
    expect(sendSms).toHaveBeenCalledTimes(1);
    expect(sendSms.mock.calls[0][0]).toBe('+27820000000');
  });

  it('pushEnabledFor still reads only VAPID readiness + device subscription (ignores mutes/quiet/cap)', async () => {
    const { svc, push } = makeService();
    await expect(svc.pushEnabledFor('b1')).resolves.toBe(true);
    expect(push.isReady).toHaveBeenCalled();
    expect(push.hasActiveSubscription).toHaveBeenCalledWith('b1', 'BUYER');
  });
});
