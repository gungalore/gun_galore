// Courier 48h automatic release (operator policy, 2026-12).
//
// A COURIER order the carrier marked delivered is auto-released to the seller
// if, 48 hours after delivery, it is STILL HELD, unconfirmed, undisputed,
// uncancelled, un-rejected and not a swap leg. The auto-release path must
// reuse every confirmDelivery side effect EXCEPT that it must never stamp
// confirmedDeliveryAt or record BUYER_CONFIRMED_DELIVERY (the buyer did not
// confirm), and it must do nothing at all when its atomic CAS loses a race.
jest.mock('meilisearch', () => ({ Meilisearch: class {} }));

import { BadRequestException } from '@nestjs/common';
import { TransactionsService } from './transactions.service';
import { NotificationsService } from '../notifications/notifications.service';

const HOUR = 60 * 60 * 1000;
const NOW = new Date('2026-12-14T12:00:00.000Z');
const CUTOFF = new Date(NOW.getTime() - 48 * HOUR);

async function flush() {
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
}

// The row read by autoReleaseDeliveredCourierOrder (findUnique), plus the
// include-shaped fields sendReleasedNotification and confirmDelivery use.
function courierTx(over: Record<string, unknown> = {}) {
  return {
    id: 'TX1',
    buyerId: 'B1',
    sellerId: 'S1',
    orderId: null as string | null,
    shippingMethod: 'COURIER' as string,
    paymentStatus: 'HELD' as string,
    paidAt: new Date(NOW.getTime() - 4 * 24 * HOUR),
    acceptedAt: new Date(NOW.getTime() - 4 * 24 * HOUR),
    dispatchedAt: new Date(NOW.getTime() - 3 * 24 * HOUR),
    deliveredAt: new Date(NOW.getTime() - 49 * HOUR),
    confirmedDeliveryAt: null as Date | null,
    cancellationRequestedAt: null as Date | null,
    rejectedAt: null as Date | null,
    swapId: null as string | null,
    shipsWithId: null as string | null,
    sellerPayout: 90_000,
    buyerTotal: 100_000,
    paymentProvider: 'OZOW',
    peachPreauthAuthorisedAt: null as Date | null,
    peachPreauthCapturedAt: null as Date | null,
    peachPreauthReversedAt: null as Date | null,
    buyer: { id: 'B1' },
    listing: { isFirearm: false, title: 'Rifle scope' },
    seller: {
      email: 'seller@x.co',
      firstName: 'Sam',
      lastName: 'Seller',
      phone: '0820000000',
      username: 'sam',
    },
    ...over,
  };
}

function makeHarness(
  opts: {
    due?: { id: string }[];
    tx?: Record<string, unknown> | null;
    // Result of each updateMany call, in order. Omitted → CAS claims succeed
    // (primary 1; a sibling group release returns how many ids it was given).
    updateManyCounts?: number[];
    siblingIds?: string[];
  } = {},
) {
  const txRow = opts.tx === undefined ? courierTx() : opts.tx;
  const siblingSet = new Set(opts.siblingIds ?? []);
  const counts = [...(opts.updateManyCounts ?? [])];
  let findUniqueCalls = 0;
  const prisma: any = {
    transaction: {
      findMany: jest.fn(async (args: any) => {
        // The sibling lookup is the only findMany with an OR clause.
        if (args?.where?.OR) {
          return (opts.siblingIds ?? []).map((id) => ({ id }));
        }
        return opts.due ?? [];
      }),
      findUnique: jest.fn(async (args: any) => {
        findUniqueCalls += 1;
        const id = args?.where?.id;
        // Auto-release's own read carries the Peach pre-auth fields; the
        // helper's notification lookup is the include-shaped one.
        const isAutoRead = !!args?.select?.shipsWithId;
        if (isAutoRead) {
          return txRow ? { ...(txRow as object), id } : null;
        }
        if (siblingSet.has(id)) return courierTx({ id });
        return txRow ? { ...(txRow as object), id } : null;
      }),
      updateMany: jest.fn(async (args: any) => {
        if (counts.length > 0) return { count: counts.shift() };
        const ids = args?.where?.id?.in;
        if (Array.isArray(ids)) return { count: ids.length };
        // Mimic the DB: a row that is no longer HELD cannot satisfy the CAS.
        if (txRow && (txRow as { paymentStatus?: string }).paymentStatus !== 'HELD') {
          return { count: 0 };
        }
        return { count: 1 };
      }),
    },
    user: { update: jest.fn().mockResolvedValue({}) },
    $transaction: jest.fn(async (arg: any) => {
      if (typeof arg === 'function') return arg(prisma);
      return Promise.all(arg);
    }),
  };
  const notifications = {
    paymentReleasedSeller: jest.fn().mockResolvedValue(undefined),
    resolveByEntity: jest.fn().mockResolvedValue(undefined),
  };
  const zoho = {
    createCommissionInvoice: jest.fn().mockResolvedValue(undefined),
    createBuyerInvoice: jest.fn().mockResolvedValue(undefined),
    createShippingCostJournal: jest.fn().mockResolvedValue(undefined),
  };
  const tracking = { recordInternal: jest.fn().mockResolvedValue(undefined) };
  const service = new TransactionsService(
    prisma as never,
    {} as never,
    notifications as never,
    {} as never,
    {} as never,
    {} as never,
    tracking as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    zoho as never,
    {} as never,
    {} as never,
  );
  return { service, prisma, notifications, zoho, tracking, findUniqueCalls: () => findUniqueCalls };
}

describe('TransactionsService.autoReleaseDeliveredCourierOrders', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('scans only COURIER orders still HELD and 48h past delivery, with no confirmation/dispute/cancellation', async () => {
    const { service, prisma } = makeHarness({ due: [] });
    const res = await service.autoReleaseDeliveredCourierOrders();

    expect(res).toEqual({ scanned: 0, released: 0 });
    expect(prisma.transaction.findMany).toHaveBeenCalledTimes(1);
    const args = prisma.transaction.findMany.mock.calls[0][0] as any;
    expect(args.where).toEqual({
      shippingMethod: 'COURIER',
      paymentStatus: 'HELD',
      paidAt: { not: null },
      acceptedAt: { not: null },
      dispatchedAt: { not: null },
      deliveredAt: { not: null, lte: CUTOFF },
      confirmedDeliveryAt: null,
      cancellationRequestedAt: null,
      rejectedAt: null,
      swapId: null,
    });
    // 48h exactly: deliveredAt must be <= now - 48h.
    expect((args.where.deliveredAt.lte as Date).getTime()).toBe(
      NOW.getTime() - 48 * HOUR,
    );
    expect(args.take).toBe(200);
    expect(prisma.transaction.updateMany).not.toHaveBeenCalled();
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('releases a delivered courier order after 48h without stamping confirmedDeliveryAt', async () => {
    const { service, prisma, notifications, zoho, tracking } = makeHarness({
      due: [{ id: 'TX1' }],
    });
    const res = await service.autoReleaseDeliveredCourierOrders();
    await flush();

    expect(res).toEqual({ scanned: 1, released: 1 });

    // Atomic CAS: every eligibility predicate is repeated in the claim.
    const claim = prisma.transaction.updateMany.mock.calls[0][0] as any;
    expect(claim.where).toEqual({
      id: 'TX1',
      shippingMethod: 'COURIER',
      paymentStatus: 'HELD',
      paidAt: { not: null },
      acceptedAt: { not: null },
      dispatchedAt: { not: null },
      deliveredAt: { not: null, lte: CUTOFF },
      confirmedDeliveryAt: null,
      cancellationRequestedAt: null,
      rejectedAt: null,
      swapId: null,
    });
    // RELEASED + releasedAt set. confirmedDeliveryAt is NOT set (the buyer did
    // not confirm) and the carrier's deliveredAt is not overwritten.
    expect(claim.data).toEqual({
      paymentStatus: 'RELEASED',
      releasedAt: NOW,
      shippingStatus: 'DELIVERED',
    });
    expect(claim.data).not.toHaveProperty('confirmedDeliveryAt');
    expect(claim.data).not.toHaveProperty('deliveredAt');

    // Seller totalSales incremented once, atomically with the claim.
    expect(prisma.user.update).toHaveBeenCalledTimes(1);
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: 'S1' },
      data: { totalSales: { increment: 1 } },
    });

    // Timeline: auto-release status + payout release, never BUYER_CONFIRMED.
    expect(tracking.recordInternal).toHaveBeenCalledWith(
      'TX1',
      'AUTO_RELEASED_AFTER_REVIEW',
      { occurredAt: NOW },
    );
    expect(tracking.recordInternal).toHaveBeenCalledWith('TX1', 'PAYOUT_RELEASED', {
      occurredAt: new Date(NOW.getTime() + 1),
    });
    expect(tracking.recordInternal.mock.calls.map((c) => c[1])).not.toContain(
      'BUYER_CONFIRMED_DELIVERY',
    );

    // Zoho side effects + seller notification (with the auto flag) + buyer
    // notification cleanup.
    expect(zoho.createCommissionInvoice).toHaveBeenCalledWith('TX1');
    expect(zoho.createBuyerInvoice).toHaveBeenCalledWith('TX1');
    expect(zoho.createShippingCostJournal).toHaveBeenCalledWith('TX1');
    expect(notifications.paymentReleasedSeller).toHaveBeenCalledTimes(1);
    expect(notifications.paymentReleasedSeller).toHaveBeenCalledWith(
      expect.objectContaining({
        transactionId: 'TX1',
        sellerEmail: 'seller@x.co',
        sellerName: 'Sam Seller',
        sellerPayout: 90_000,
        listingTitle: 'Rifle scope',
        auto: true,
      }),
    );
    expect(notifications.resolveByEntity).toHaveBeenCalledWith(
      'transaction',
      'TX1',
      { userId: 'B1' },
    );
  });

  it('does nothing when the CAS loses the race (count 0) — no side effects at all', async () => {
    // e.g. the buyer confirmed, raised a non-delivery dispute, requested
    // cancellation, or an admin released between the scan and the claim.
    const { service, prisma, notifications, zoho, tracking } = makeHarness({
      due: [{ id: 'TX1' }],
      updateManyCounts: [0],
    });
    const res = await service.autoReleaseDeliveredCourierOrders();
    await flush();

    expect(res).toEqual({ scanned: 1, released: 0 });
    expect(prisma.transaction.updateMany).toHaveBeenCalledTimes(1);
    // CAS must still predicate on HELD + all eligibility.
    expect((prisma.transaction.updateMany.mock.calls[0][0] as any).where).toMatchObject({
      id: 'TX1',
      paymentStatus: 'HELD',
      shippingMethod: 'COURIER',
      deliveredAt: { not: null, lte: CUTOFF },
      confirmedDeliveryAt: null,
    });
    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(prisma.transaction.findMany).toHaveBeenCalledTimes(1); // no sibling lookup
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(zoho.createCommissionInvoice).not.toHaveBeenCalled();
    expect(zoho.createBuyerInvoice).not.toHaveBeenCalled();
    expect(zoho.createShippingCostJournal).not.toHaveBeenCalled();
    expect(tracking.recordInternal).not.toHaveBeenCalled();
    expect(notifications.paymentReleasedSeller).not.toHaveBeenCalled();
    expect(notifications.resolveByEntity).not.toHaveBeenCalled();
  });

  it('releases a Pargo STORE_PICKUP order once pickup is registered (deliveredAt) and 48h pass', async () => {
    const { service, prisma, notifications } = makeHarness({
      due: [{ id: 'TX1' }],
      tx: courierTx({ deliveryOption: 'STORE_PICKUP' }),
    });
    const res = await service.autoReleaseDeliveredCourierOrders();
    await flush();

    expect(res).toEqual({ scanned: 1, released: 1 });
    // Pargo is COURIER + STORE_PICKUP; the scanner intentionally has no
    // deliveryOption filter — pickup (picked_up → DELIVERED) stamps deliveredAt.
    expect(prisma.transaction.findMany.mock.calls[0][0].where).toMatchObject({
      shippingMethod: 'COURIER',
      deliveredAt: { not: null, lte: CUTOFF },
      paymentStatus: 'HELD',
    });
    expect(notifications.paymentReleasedSeller).toHaveBeenCalledWith(
      expect.objectContaining({ transactionId: 'TX1', auto: true }),
    );
  });

  it('skips a row that is no longer HELD when re-read (disputed / confirmed / already released)', async () => {
    const { service, prisma, notifications, tracking } = makeHarness({
      due: [{ id: 'TX1' }],
      tx: courierTx({ paymentStatus: 'DISPUTED' }),
    });
    const res = await service.autoReleaseDeliveredCourierOrders();
    await flush();

    expect(res).toEqual({ scanned: 1, released: 0 });
    expect(prisma.transaction.updateMany).toHaveBeenCalledTimes(1);
    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(tracking.recordInternal).not.toHaveBeenCalled();
    expect(notifications.paymentReleasedSeller).not.toHaveBeenCalled();
  });

  it('never releases against an uncaptured Peach pre-authorisation', async () => {
    const { service, prisma, notifications, tracking } = makeHarness({
      due: [{ id: 'TX1' }],
      tx: courierTx({
        paymentProvider: 'PEACH',
        peachPreauthAuthorisedAt: new Date(NOW.getTime() - 4 * 24 * HOUR),
        peachPreauthCapturedAt: null,
        peachPreauthReversedAt: null,
      }),
    });
    const res = await service.autoReleaseDeliveredCourierOrders();
    await flush();

    expect(res).toEqual({ scanned: 1, released: 0 });
    expect(prisma.transaction.updateMany).not.toHaveBeenCalled();
    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(tracking.recordInternal).not.toHaveBeenCalled();
    expect(notifications.paymentReleasedSeller).not.toHaveBeenCalled();
  });

  it('releases eligible consolidated siblings with AUTO_RELEASED_AFTER_REVIEW, never BUYER_CONFIRMED_DELIVERY', async () => {
    // Sweep sees the carrier TX1 and its sibling SIB1. TX1's release also
    // releases SIB1 in the group; SIB1's own later claim then loses its CAS.
    const { service, prisma, notifications, zoho, tracking } = makeHarness({
      due: [{ id: 'TX1' }, { id: 'SIB1' }],
      siblingIds: ['SIB1'],
      updateManyCounts: [1, 1, 0],
    });
    const res = await service.autoReleaseDeliveredCourierOrders();
    await flush();

    expect(res).toEqual({ scanned: 2, released: 2 });
    // Primary + sibling each increment totalSales once.
    expect(prisma.user.update).toHaveBeenCalledTimes(2);
    expect(prisma.user.update).toHaveBeenNthCalledWith(1, {
      where: { id: 'S1' },
      data: { totalSales: { increment: 1 } },
    });
    expect(prisma.user.update).toHaveBeenNthCalledWith(2, {
      where: { id: 'S1' },
      data: { totalSales: { increment: 1 } },
    });
    // The sibling CAS repeats the auto eligibility and does NOT stamp
    // confirmedDeliveryAt / deliveredAt.
    const siblingUpdate = prisma.transaction.updateMany.mock.calls[1][0] as any;
    expect(siblingUpdate.where).toMatchObject({
      id: { in: ['SIB1'] },
      paymentStatus: 'HELD',
      shippingMethod: 'COURIER',
      deliveredAt: { not: null, lte: CUTOFF },
      confirmedDeliveryAt: null,
      cancellationRequestedAt: null,
      rejectedAt: null,
      swapId: null,
    });
    expect(siblingUpdate.data).toEqual({
      paymentStatus: 'RELEASED',
      releasedAt: NOW,
      shippingStatus: 'DELIVERED',
    });
    expect(siblingUpdate.data).not.toHaveProperty('confirmedDeliveryAt');

    // Both rows get their Zoho docs + auto timeline + auto-flagged seller
    // notification; the timeline never says the buyer confirmed.
    for (const id of ['SIB1', 'TX1']) {
      expect(zoho.createCommissionInvoice).toHaveBeenCalledWith(id);
      expect(zoho.createBuyerInvoice).toHaveBeenCalledWith(id);
      expect(zoho.createShippingCostJournal).toHaveBeenCalledWith(id);
      expect(tracking.recordInternal).toHaveBeenCalledWith(
        id,
        'AUTO_RELEASED_AFTER_REVIEW',
        { occurredAt: NOW },
      );
      expect(tracking.recordInternal).toHaveBeenCalledWith(id, 'PAYOUT_RELEASED', {
        occurredAt: new Date(NOW.getTime() + 1),
      });
    }
    expect(tracking.recordInternal.mock.calls.map((c) => c[1])).not.toContain(
      'BUYER_CONFIRMED_DELIVERY',
    );
    expect(notifications.paymentReleasedSeller).toHaveBeenCalledTimes(2);
    for (const call of notifications.paymentReleasedSeller.mock.calls) {
      expect(call[0]).toMatchObject({ auto: true });
    }
    expect(notifications.resolveByEntity).toHaveBeenCalledWith(
      'transaction',
      'SIB1',
      { userId: 'B1' },
    );
    expect(notifications.resolveByEntity).toHaveBeenCalledWith(
      'transaction',
      'TX1',
      { userId: 'B1' },
    );
  });

  it('syncs the parent order after an auto-release (same as confirmDelivery)', async () => {
    const { service, prisma } = makeHarness({
      due: [{ id: 'TX1' }],
      tx: courierTx({ orderId: 'ORD1' }),
    });
    const syncSpy = jest
      .spyOn(service as any, 'syncOrderStatus')
      .mockResolvedValue(undefined);
    const res = await service.autoReleaseDeliveredCourierOrders();
    await flush();

    expect(res).toEqual({ scanned: 1, released: 1 });
    expect(syncSpy).toHaveBeenCalledWith('ORD1');
    expect(prisma.user.update).toHaveBeenCalledTimes(1);
  });
});

describe('TransactionsService.confirmDelivery (buyer confirm path unchanged)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('still stamps confirmedDeliveryAt, records BUYER_CONFIRMED_DELIVERY and notifies with auto=false', async () => {
    const { service, prisma, notifications, zoho, tracking } = makeHarness({
      tx: courierTx(),
    });
    const res = await service.confirmDelivery('TX1', 'B1');
    await flush();

    expect(res).toEqual({ released: true });
    expect(prisma.transaction.findMany).toHaveBeenCalledTimes(1); // sibling lookup only
    const claim = prisma.transaction.updateMany.mock.calls[0][0] as any;
    expect(claim.where).toMatchObject({
      id: 'TX1',
      paymentStatus: 'HELD',
      paidAt: { not: null },
      acceptedAt: { not: null },
      dispatchedAt: { not: null },
      confirmedDeliveryAt: null,
      cancellationRequestedAt: null,
      rejectedAt: null,
    });
    expect(claim.data).toEqual({
      paymentStatus: 'RELEASED',
      releasedAt: NOW,
      confirmedDeliveryAt: NOW,
      deliveredAt: expect.any(Date),
      shippingStatus: 'DELIVERED',
    });
    // deliveredAt was already set by the carrier, so it is preserved.
    expect((claim.data.deliveredAt as Date).getTime()).toBe(
      new Date(NOW.getTime() - 49 * HOUR).getTime(),
    );
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: 'S1' },
      data: { totalSales: { increment: 1 } },
    });

    expect(tracking.recordInternal).toHaveBeenCalledWith(
      'TX1',
      'BUYER_CONFIRMED_DELIVERY',
      { occurredAt: NOW },
    );
    expect(tracking.recordInternal).toHaveBeenCalledWith('TX1', 'PAYOUT_RELEASED', {
      occurredAt: new Date(NOW.getTime() + 1),
    });
    expect(tracking.recordInternal.mock.calls.map((c) => c[1])).not.toContain(
      'AUTO_RELEASED_AFTER_REVIEW',
    );
    expect(zoho.createCommissionInvoice).toHaveBeenCalledWith('TX1');
    expect(zoho.createBuyerInvoice).toHaveBeenCalledWith('TX1');
    expect(zoho.createShippingCostJournal).toHaveBeenCalledWith('TX1');
    expect(notifications.paymentReleasedSeller).toHaveBeenCalledWith(
      expect.objectContaining({ transactionId: 'TX1', auto: false }),
    );
    expect(notifications.resolveByEntity).toHaveBeenCalledWith(
      'transaction',
      'TX1',
      { userId: 'B1' },
    );
  });

  it('still rejects a stale confirmDelivery when the guarded CAS returns 0, with no side effects', async () => {
    const { service, prisma, notifications, zoho, tracking } = makeHarness({
      tx: courierTx(),
      updateManyCounts: [0],
    });
    await expect(service.confirmDelivery('TX1', 'B1')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await flush();

    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(zoho.createCommissionInvoice).not.toHaveBeenCalled();
    expect(tracking.recordInternal).not.toHaveBeenCalled();
    expect(notifications.paymentReleasedSeller).not.toHaveBeenCalled();
    expect(notifications.resolveByEntity).not.toHaveBeenCalled();
  });
});

describe('courier release notification copy', () => {
  function makeNotifications() {
    const emails: { to: string; subject: string; html: string }[] = [];
    const svc = Object.create(
      NotificationsService.prototype,
    ) as NotificationsService;
    Object.assign(svc as unknown as Record<string, unknown>, {
      appUrl: 'https://alloutdoor.co.za',
      persistByEmail: jest.fn().mockResolvedValue(undefined),
      email: jest.fn((content: unknown) => JSON.stringify(content)),
      send: jest.fn(async (to: string, subject: string, html: string) => {
        emails.push({ to, subject, html });
      }),
      sendSms: jest.fn().mockResolvedValue(undefined),
    });
    return { svc, emails };
  }

  const sellerArgs = {
    sellerEmail: 'seller@x.co',
    sellerName: 'Sam Seller',
    sellerPhone: '0820000000',
    listingTitle: 'Rifle scope',
    sellerPayout: 90_000,
    transactionId: 'TX1',
  };

  it('auto-release seller email says the 48-hour review window ended with no issue raised — never that the buyer confirmed', async () => {
    const { svc, emails } = makeNotifications();
    await svc.paymentReleasedSeller({ ...sellerArgs, auto: true });

    expect(emails).toHaveLength(1);
    expect(emails[0].html).toContain('48-hour review window after delivery');
    expect(emails[0].html).toContain('no issue raised');
    expect(emails[0].html).not.toContain('buyer has confirmed delivery');
  });

  it('buyer-confirm seller email is unchanged (still says the buyer confirmed)', async () => {
    const { svc, emails } = makeNotifications();
    await svc.paymentReleasedSeller(sellerArgs);

    expect(emails).toHaveLength(1);
    expect(emails[0].html).toContain('the buyer has confirmed delivery');
    expect(emails[0].html).not.toContain('48-hour review window');
  });

  it('buyer delivered row and seller delivered row both state the 48h automatic release', async () => {
    const { svc } = makeNotifications();
    await svc.shippingDelivered(
      'buyer@x.co',
      'Bo Buyer',
      'Rifle scope',
      'TX1',
      '0830000000',
    );
    await svc.sellerParcelDelivered(sellerArgs);

    const persist = (svc as unknown as { persistByEmail: jest.Mock }).persistByEmail;
    const buyerRow = persist.mock.calls[0][1] as { body: string };
    const sellerRow = persist.mock.calls[1][1] as { body: string };
    expect(buyerRow.body).toContain('48 hours of delivery');
    expect(buyerRow.body).toContain('payment is released automatically');
    expect(sellerRow.body).toContain('automatically 48 hours after delivery');
  });
});
