jest.mock('meilisearch', () => ({ Meilisearch: class {} }));

import { PaymentProvider } from '@prisma/client';
import { TransactionsService } from './transactions.service';
import { FeeCalculator } from './fee.calculator';

function makeService() {
  const prisma = {
    order: {
      findUnique: jest.fn(),
      update: jest.fn().mockResolvedValue({}),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    transaction: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
      update: jest.fn().mockResolvedValue({}),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    listing: {
      findUnique: jest.fn(),
      update: jest.fn().mockResolvedValue({}),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    offer: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
    adminAlert: { create: jest.fn().mockResolvedValue({}), updateMany: jest.fn() },
    user: { findUnique: jest.fn(), update: jest.fn() },
    $transaction: jest.fn(async (arg: unknown) =>
      Array.isArray(arg) ? Promise.all(arg) : arg,
    ),
  };
  const notifications = {
    saleRejectedBuyer: jest.fn().mockResolvedValue(undefined),
    preauthExpiredSeller: jest.fn().mockResolvedValue(undefined),
    resolveByEntity: jest.fn().mockResolvedValue(undefined),
    saleAcceptedBuyer: jest.fn().mockResolvedValue(undefined),
  };
  const tracking = { recordInternal: jest.fn().mockResolvedValue(undefined) };
  const shipping = {
    cancelForTransaction: jest.fn().mockResolvedValue(undefined),
    bookForTransaction: jest.fn().mockResolvedValue(undefined),
  };
  const rails = {
    reversePreauth: jest.fn(),
    capturePreauth: jest.fn(),
    refund: jest.fn(),
    findSuccessfulPreauthTransaction: jest.fn().mockResolvedValue(null),
  };
  const peach = {
    reversePreauth: jest.fn(),
    capturePreauth: jest.fn(),
    findSuccessfulCardTransaction: jest.fn().mockResolvedValue(null),
  };
  const wishlistAlerts = {
    notifyItemSold: jest.fn().mockResolvedValue(undefined),
  };
  const fraudRisk = { evaluate: jest.fn().mockResolvedValue(undefined) };
  const kyc = { enforceAtPayment: jest.fn().mockResolvedValue(undefined) };
  const zohoBooks = {
    createBuyerInvoice: jest.fn().mockResolvedValue(undefined),
    createOrderBuyerInvoice: jest.fn().mockResolvedValue(undefined),
    retryRefundCreditNotes: jest.fn().mockResolvedValue(undefined),
  };
  const service = new TransactionsService(
    prisma as never,
    new FeeCalculator() as never,
    notifications as never,
    {} as never,
    kyc as never,
    shipping as never,
    tracking as never,
    {} as never,
    {} as never,
    fraudRisk as never,
    {} as never,
    zohoBooks as never,
    wishlistAlerts as never,
    {} as never,
    {} as never,
    rails as never,
    peach as never,
  );
  return {
    service,
    prisma,
    notifications,
    tracking,
    shipping,
    rails,
    peach,
    zohoBooks,
  };
}

function openPreauthTx(over: Record<string, unknown> = {}) {
  return {
    id: 'TX1',
    sellerId: 'S1',
    buyerId: 'B1',
    buyerTotal: 100_000,
    paidAt: new Date('2026-12-14T10:00:00Z'),
    acceptDeadlineAt: new Date(Date.now() + 24 * 3600_000),
    paymentStatus: 'HELD',
    paymentProvider: PaymentProvider.PEACH,
    gatewayPaymentId: 'PA1',
    gatewayMerchantRef: 'GGREF123',
    gatewayCheckoutId: 'CHK1',
    peachPreauthAuthorisedAt: new Date('2026-12-14T10:00:00Z'),
    peachPreauthCapturedAt: null,
    peachPreauthCaptureId: null,
    peachPreauthReversedAt: null,
    peachPreauthReverseId: null,
    rejectedAt: null,
    acceptedAt: null,
    cancellationRequestedAt: null,
    cancelledByBuyerAt: null,
    shippingMethod: 'PRIVATE_ARRANGE',
    listing: { id: 'L1', title: 'Test listing' },
    buyer: {
      email: 'buyer@example.com',
      firstName: 'Buyer',
      phone: null,
      username: 'buyer',
    },
    ...over,
  };
}

describe('refundOnRail — Peach pre-authorisation handling', () => {
  it('reverses an open PA instead of refunding it, and stamps the reversal', async () => {
    const { service, prisma, rails } = makeService();
    rails.reversePreauth.mockResolvedValue({
      success: true,
      id: 'RV1',
      resultCode: '000.100.110',
    });

    const r = await service.refundOnRail(
      {
        id: 'TX1',
        paymentProvider: PaymentProvider.PEACH,
        gatewayPaymentId: 'PA1',
        gatewayMerchantRef: 'GGREF123',
        peachPreauthAuthorisedAt: new Date(),
        peachPreauthCapturedAt: null,
        peachPreauthReversedAt: null,
      },
      100_000,
    );

    expect(r.success).toBe(true);
    expect(r.reversed).toBe(true);
    expect(rails.reversePreauth).toHaveBeenCalledWith(
      PaymentProvider.PEACH,
      'PA1',
      100_000,
    );
    expect(rails.refund).not.toHaveBeenCalled();
    expect(prisma.transaction.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'TX1' },
        data: expect.objectContaining({
          peachPreauthReversedAt: expect.any(Date),
          peachPreauthReverseId: 'RV1',
        }),
      }),
    );
  });

  it('recovers a lost RV response by querying the Card API by merchant reference', async () => {
    const { service, rails } = makeService();
    rails.reversePreauth.mockResolvedValue({
      success: false,
      resultCode: '800.100.152',
    });
    rails.findSuccessfulPreauthTransaction.mockResolvedValue({ id: 'RV1' });

    const r = await service.refundOnRail(
      {
        id: 'TX1',
        paymentProvider: PaymentProvider.PEACH,
        gatewayPaymentId: 'PA1',
        gatewayMerchantRef: 'GGREF123',
        peachPreauthAuthorisedAt: new Date(),
        peachPreauthCapturedAt: null,
        peachPreauthReversedAt: null,
      },
      100_000,
    );

    expect(r).toMatchObject({ success: true, reversed: true });
    expect(rails.findSuccessfulPreauthTransaction).toHaveBeenCalledWith(
      'GGREF123',
      'RV',
      { amountCents: 100_000, referencedId: 'PA1' },
    );
  });

  it('refunds a captured PA against its capture id, not the PA id', async () => {
    const { service, rails } = makeService();
    rails.refund.mockResolvedValue({ success: true, resultCode: 'OK' });

    await service.refundOnRail(
      {
        id: 'TX1',
        paymentProvider: PaymentProvider.PEACH,
        gatewayPaymentId: 'PA1',
        gatewayMerchantRef: 'GGREF123',
        peachPreauthAuthorisedAt: new Date(),
        peachPreauthCapturedAt: new Date(),
        peachPreauthCaptureId: 'CP1',
        peachPreauthReversedAt: null,
      },
      100_000,
    );

    expect(rails.refund).toHaveBeenCalledWith(
      PaymentProvider.PEACH,
      'CP1',
      100_000,
    );
    expect(rails.reversePreauth).not.toHaveBeenCalled();
  });
});

describe('markPaid — PA authorisation state', () => {
  function setupMarkPaid() {
    const ctx = makeService();
    const txc = {
      transaction: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUnique: jest.fn(),
      },
      listing: {
        findUnique: jest.fn().mockResolvedValue({
          status: 'ACTIVE',
          trackInventory: false,
          quantityAvailable: 1,
          quantityReserved: 0,
        }),
        update: jest.fn().mockResolvedValue({}),
      },
    };
    ctx.prisma.$transaction.mockImplementation(async (cb: (t: unknown) => unknown) =>
      cb(txc),
    );
    jest.spyOn(ctx.service as never, 'rejectSiblingOffersOnSale' as never).mockResolvedValue(undefined as never);
    jest.spyOn(ctx.service as never, 'resolveBuyerPaymentNotifications' as never).mockResolvedValue(undefined as never);
    jest.spyOn(ctx.service as never, 'sendSaleNotifications' as never).mockResolvedValue(undefined as never);
    return { ...ctx, txc };
  }

  it('stamps peachPreauthAuthorisedAt for a PA payment', async () => {
    const { service, txc } = setupMarkPaid();
    await (service as any).markPaid(
      'TX1',
      {
        paymentId: 'PA1',
        resultCode: '000.100.110',
        amount: 100_000,
        currency: 'ZAR',
        merchantTransactionId: 'TX1',
        isSuccess: true,
        paymentType: 'PA',
      },
      { id: 'L1', sellerId: 'S1' },
      100_000,
    );
    const data = txc.transaction.updateMany.mock.calls[0][0].data;
    expect(data.peachPreauthAuthorisedAt).toBeInstanceOf(Date);
    expect(data.paidAt).toBeInstanceOf(Date);
  });

  it('does not mark a DB payment as a pre-authorisation', async () => {
    const { service, txc } = setupMarkPaid();
    await (service as any).markPaid(
      'TX1',
      {
        paymentId: 'DB1',
        resultCode: '000.100.110',
        amount: 100_000,
        currency: 'ZAR',
        merchantTransactionId: 'TX1',
        isSuccess: true,
        paymentType: 'DB',
      },
      { id: 'L1', sellerId: 'S1' },
      100_000,
    );
    const data = txc.transaction.updateMany.mock.calls[0][0].data;
    expect(data.peachPreauthAuthorisedAt).toBeUndefined();
  });
});

describe('acceptTransaction — capture before acceptance', () => {
  it('captures the PA before stamping acceptance', async () => {
    const { service, prisma } = makeService();
    const tx = openPreauthTx();
    prisma.transaction.findUnique.mockResolvedValue(tx);
    prisma.user.findUnique.mockResolvedValue({ id: 'S1' });
    const capture = jest
      .spyOn(service as never, 'capturePreauthOnAccept' as never)
      .mockResolvedValue(undefined as never);
    const stamp = jest
      .spyOn(service as never, '_stampAcceptAndBook' as never)
      .mockResolvedValue({ acceptedAt: new Date(), dispatchDeadlineAt: new Date() } as never);

    await service.acceptTransaction('TX1', 'S1');

    expect(capture).toHaveBeenCalledTimes(1);
    expect(stamp).toHaveBeenCalledTimes(1);
    expect(capture.mock.invocationCallOrder[0]).toBeLessThan(
      stamp.mock.invocationCallOrder[0],
    );
  });

  it('does not accept the sale when capture fails', async () => {
    const { service, prisma } = makeService();
    prisma.transaction.findUnique.mockResolvedValue(openPreauthTx());
    prisma.user.findUnique.mockResolvedValue({ id: 'S1' });
    jest
      .spyOn(service as never, 'capturePreauthOnAccept' as never)
      .mockRejectedValue(new Error('capture declined') as never);
    const stamp = jest
      .spyOn(service as never, '_stampAcceptAndBook' as never)
      .mockResolvedValue({ acceptedAt: new Date(), dispatchDeadlineAt: new Date() } as never);

    await expect(service.acceptTransaction('TX1', 'S1')).rejects.toThrow(
      'capture declined',
    );
    expect(stamp).not.toHaveBeenCalled();
  });

  it('refuses to accept an open PA after the 48h window (no late capture)', async () => {
    const { service, prisma } = makeService();
    prisma.transaction.findUnique.mockResolvedValue(
      openPreauthTx({ acceptDeadlineAt: new Date(Date.now() - 1000) }),
    );
    prisma.user.findUnique.mockResolvedValue({ id: 'S1' });
    const capture = jest
      .spyOn(service as never, 'capturePreauthOnAccept' as never)
      .mockResolvedValue(undefined as never);

    await expect(service.acceptTransaction('TX1', 'S1')).rejects.toThrow(
      /acceptance window has closed/i,
    );
    expect(capture).not.toHaveBeenCalled();
  });
});

describe('capturePreauthOnAccept', () => {
  const tx = openPreauthTx({ gatewayMerchantRef: 'GGREF123' }) as any;

  it('stores the capture id after a successful CP', async () => {
    const { service, prisma, rails } = makeService();
    rails.capturePreauth.mockResolvedValue({
      success: true,
      id: 'CP1',
    });
    await (service as any).capturePreauthOnAccept(tx);
    expect(rails.capturePreauth).toHaveBeenCalledWith(
      PaymentProvider.PEACH,
      'PA1',
      100_000,
    );
    expect(prisma.transaction.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'TX1' },
        data: expect.objectContaining({
          peachPreauthCapturedAt: expect.any(Date),
          peachPreauthCaptureId: 'CP1',
        }),
      }),
    );
  });

  it('recovers a lost CP response from the Card API query', async () => {
    const { service, rails, prisma } = makeService();
    rails.capturePreauth.mockResolvedValue({
      success: false,
      resultCode: '800.100.152',
    });
    rails.findSuccessfulPreauthTransaction.mockResolvedValue({ id: 'CP1' });
    await (service as any).capturePreauthOnAccept(tx);
    expect(rails.findSuccessfulPreauthTransaction).toHaveBeenCalledWith(
      'GGREF123',
      'CP',
      { amountCents: 100_000, referencedId: 'PA1' },
    );
    expect(prisma.transaction.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ peachPreauthCaptureId: 'CP1' }),
      }),
    );
  });

  it('throws and alerts when the capture fails and no CP exists', async () => {
    const { service, rails, prisma } = makeService();
    rails.capturePreauth.mockResolvedValue({
      success: false,
      resultCode: '800.100.152',
    });
    rails.findSuccessfulPreauthTransaction.mockResolvedValue(null);
    await expect(
      (service as any).capturePreauthOnAccept(tx),
    ).rejects.toThrow(/could not charge the card/i);
    expect(prisma.transaction.update).not.toHaveBeenCalled();
    expect(prisma.adminAlert.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          type: 'PEACH_PREAUTH_CAPTURE_FAILED',
          urgent: true,
        }),
      }),
    );
  });
});

describe('releaseStalePreauth — 48h accept window expiry', () => {
  const staleTx = {
    id: 'TX1',
    listingId: 'L1',
    buyerTotal: 100_000,
    quantity: 1,
    gatewayPaymentId: 'PA1',
    gatewayMerchantRef: 'GGREF123',
    listing: {
      id: 'L1',
      title: 'Test listing',
      trackInventory: false,
      listingType: 'BUY_NOW',
    },
    buyer: {
      email: 'buyer@example.com',
      firstName: 'Buyer',
      phone: null,
      username: 'buyer',
    },
    seller: {
      email: 'seller@example.com',
      firstName: 'Seller',
      phone: null,
      username: 'seller',
    },
  } as any;

  it('reverses the hold, closes the sale and tells the buyer they were not charged', async () => {
    const { service, prisma, rails, notifications } = makeService();
    rails.reversePreauth.mockResolvedValue({
      success: true,
      id: 'RV1',
      resultCode: '000.100.110',
    });
    const ok = await (service as any).releaseStalePreauth(staleTx);
    expect(ok).toBe(true);
    expect(prisma.transaction.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'TX1',
          paymentStatus: 'HELD',
          peachPreauthReversedAt: null,
        }),
        data: expect.objectContaining({
          paymentStatus: 'REFUNDED',
          refundedAmount: 100_000,
          peachPreauthReversedAt: expect.any(Date),
        }),
      }),
    );
    expect(prisma.listing.update).toHaveBeenCalled();
    expect(notifications.saleRejectedBuyer).toHaveBeenCalledWith(
      expect.objectContaining({ preauthReleased: true }),
    );
  });

  it('alerts and stops retrying when the reversal fails', async () => {
    const { service, prisma, rails } = makeService();
    rails.reversePreauth.mockResolvedValue({
      success: false,
      resultCode: '800.100.152',
    });
    rails.findSuccessfulPreauthTransaction.mockResolvedValue(null);
    const ok = await (service as any).releaseStalePreauth(staleTx);
    expect(ok).toBe(false);
    expect(prisma.transaction.updateMany).not.toHaveBeenCalled();
    expect(prisma.transaction.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'TX1' },
        data: expect.objectContaining({ acceptEscalatedAt: expect.any(Date) }),
      }),
    );
    expect(prisma.adminAlert.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          type: 'PEACH_PREAUTH_RELEASE_FAILED',
          urgent: true,
        }),
      }),
    );
  });
});

describe('multi-item Peach PA - one final capture per basket', () => {
  const child = (id: string, buyerTotal: number, over: Record<string, unknown> = {}) =>
    openPreauthTx({
      id,
      orderId: 'O1',
      buyerTotal,
      gatewayPaymentId: 'PA-SHARED',
      gatewayMerchantRef: null,
      ...over,
    }) as any;
  const orderFor = (children: any[], over: Record<string, unknown> = {}) => ({
    id: 'O1',
    buyerTotal: children.reduce((sum, c) => sum + c.buyerTotal, 0),
    paymentProvider: PaymentProvider.PEACH,
    gatewayPaymentId: 'PA-SHARED',
    gatewayMerchantRef: 'ORD-O1-current',
    peachPreauthFinalisingAt: null,
    peachPreauthFinalisedAt: null,
    transactions: children,
    ...over,
  });
  const claimed = (order: ReturnType<typeof orderFor>) => ({
    ...order,
    peachPreauthFinalisingAt: new Date(),
  });

  it('waits while a sibling is undecided and sends no CP or RV', async () => {
    const { service, prisma, rails } = makeService();
    const order = orderFor([
      child('TX-A', 60_000, { acceptedAt: new Date() }),
      child('TX-B', 40_000),
    ]);
    prisma.order.findUnique.mockResolvedValue(order);

    await expect(service.finalisePeachPreauthOrder('O1')).resolves.toBe(false);

    expect(prisma.order.updateMany).not.toHaveBeenCalled();
    expect(rails.capturePreauth).not.toHaveBeenCalled();
    expect(rails.reversePreauth).not.toHaveBeenCalled();
  });

  it('both accepted: one CP for the whole accepted total, shared capture id on both children', async () => {
    const { service, prisma, rails, zohoBooks } = makeService();
    rails.capturePreauth.mockResolvedValue({ success: true, id: 'CP-ONE' });
    const order = orderFor([
      child('TX-A', 60_000, { acceptedAt: new Date() }),
      child('TX-B', 40_000, { acceptedAt: new Date() }),
    ]);
    prisma.order.findUnique
      .mockResolvedValueOnce(order)
      .mockResolvedValueOnce(claimed(order));

    await expect(service.finalisePeachPreauthOrder('O1')).resolves.toBe(true);

    expect(rails.capturePreauth.mock.calls).toEqual([
      [PaymentProvider.PEACH, 'PA-SHARED', 100_000],
    ]);
    expect(rails.reversePreauth).not.toHaveBeenCalled();
    const capturedUpdate = prisma.transaction.updateMany.mock.calls.find(
      (c: any[]) => c[0].data.peachPreauthCaptureId === 'CP-ONE',
    );
    expect(capturedUpdate).toBeDefined();
    expect(capturedUpdate[0].where.id.in).toEqual(['TX-A', 'TX-B']);
    expect(prisma.order.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'O1' },
        data: {
          peachPreauthFinalisingAt: null,
          peachPreauthFinalisedAt: expect.any(Date),
        },
      }),
    );
    expect(zohoBooks.createBuyerInvoice.mock.calls).toEqual([
      ['TX-A'],
      ['TX-B'],
    ]);
  });

  it('mixed accept/decline: one CP for accepted shares only; declined child is closed without an RV', async () => {
    const { service, prisma, rails, zohoBooks } = makeService();
    rails.capturePreauth.mockResolvedValue({ success: true, id: 'CP-ONE' });
    const order = orderFor([
      child('TX-A', 60_000, { acceptedAt: new Date() }),
      child('TX-B', 40_000, {
        rejectedAt: new Date(),
        paymentStatus: 'REFUNDED',
      }),
    ]);
    prisma.order.findUnique
      .mockResolvedValueOnce(order)
      .mockResolvedValueOnce(claimed(order));

    await expect(service.finalisePeachPreauthOrder('O1')).resolves.toBe(true);

    expect(rails.capturePreauth.mock.calls).toEqual([
      [PaymentProvider.PEACH, 'PA-SHARED', 60_000],
    ]);
    expect(rails.reversePreauth).not.toHaveBeenCalled();
    const updates = prisma.transaction.updateMany.mock.calls.map(
      (c: any[]) => c[0],
    );
    expect(updates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          where: expect.objectContaining({ id: { in: ['TX-A'] } }),
          data: expect.objectContaining({ peachPreauthCaptureId: 'CP-ONE' }),
        }),
        expect.objectContaining({
          where: expect.objectContaining({ id: { in: ['TX-B'] } }),
          data: expect.objectContaining({
            peachPreauthReversedAt: expect.any(Date),
          }),
        }),
      ]),
    );
    const declinedUpdate = updates.find((u: any) => u.where.id.in.includes('TX-B'));
    expect(declinedUpdate.data.peachPreauthReverseId).toBeUndefined();
    expect(zohoBooks.createBuyerInvoice.mock.calls).toEqual([['TX-A']]);
  });

  it('all declined: one full RV for the order total, with one shared reversal id', async () => {
    const { service, prisma, rails, zohoBooks } = makeService();
    rails.reversePreauth.mockResolvedValue({ success: true, id: 'RV-ONE' });
    const order = orderFor([
      child('TX-A', 60_000, {
        rejectedAt: new Date(),
        paymentStatus: 'REFUNDED',
      }),
      child('TX-B', 40_000, {
        rejectedAt: new Date(),
        paymentStatus: 'REFUNDED',
      }),
    ]);
    prisma.order.findUnique
      .mockResolvedValueOnce(order)
      .mockResolvedValueOnce(claimed(order));

    await expect(service.finalisePeachPreauthOrder('O1')).resolves.toBe(true);

    expect(rails.capturePreauth).not.toHaveBeenCalled();
    expect(rails.reversePreauth.mock.calls).toEqual([
      [PaymentProvider.PEACH, 'PA-SHARED', 100_000],
    ]);
    const releasedUpdate = prisma.transaction.updateMany.mock.calls[0][0];
    expect(releasedUpdate.where.id.in).toEqual(['TX-A', 'TX-B']);
    expect(releasedUpdate.data).toEqual(
      expect.objectContaining({ peachPreauthReverseId: 'RV-ONE' }),
    );
    expect(zohoBooks.createBuyerInvoice).not.toHaveBeenCalled();
  });

  it('recovers one lost CP for this PA and amount from the Order reference', async () => {
    const { service, prisma, rails } = makeService();
    rails.capturePreauth.mockResolvedValue({
      success: false,
      resultCode: 'timeout',
    });
    rails.findSuccessfulPreauthTransaction.mockResolvedValue({ id: 'CP-REC' });
    const order = orderFor([
      child('TX-A', 60_000, { acceptedAt: new Date() }),
      child('TX-B', 40_000, { acceptedAt: new Date() }),
    ]);
    prisma.order.findUnique
      .mockResolvedValueOnce(order)
      .mockResolvedValueOnce(claimed(order));

    await expect(service.finalisePeachPreauthOrder('O1')).resolves.toBe(true);

    expect(rails.findSuccessfulPreauthTransaction).toHaveBeenCalledWith(
      'ORD-O1-current',
      'CP',
      { amountCents: 100_000, referencedId: 'PA-SHARED' },
    );
    expect(prisma.transaction.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ peachPreauthCaptureId: 'CP-REC' }),
      }),
    );
  });

  it('releases the claim and alerts when no successful CP can be confirmed', async () => {
    const { service, prisma, rails } = makeService();
    rails.capturePreauth.mockResolvedValue({
      success: false,
      resultCode: 'declined',
    });
    rails.findSuccessfulPreauthTransaction.mockResolvedValue(null);
    const order = orderFor([
      child('TX-A', 60_000, { acceptedAt: new Date() }),
      child('TX-B', 40_000, { acceptedAt: new Date() }),
    ]);
    prisma.order.findUnique
      .mockResolvedValueOnce(order)
      .mockResolvedValueOnce(claimed(order));

    await expect(service.finalisePeachPreauthOrder('O1')).resolves.toBe(false);

    expect(prisma.order.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'O1',
          peachPreauthFinalisedAt: null,
        }),
        data: { peachPreauthFinalisingAt: null },
      }),
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.adminAlert.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          type: 'PEACH_PREAUTH_CAPTURE_FAILED',
          referenceId: 'O1',
          urgent: true,
        }),
      }),
    );
  });

  it('loses the race on the order claim and sends nothing', async () => {
    const { service, prisma, rails } = makeService();
    prisma.order.updateMany.mockResolvedValueOnce({ count: 0 });
    const order = orderFor([
      child('TX-A', 60_000, { acceptedAt: new Date() }),
      child('TX-B', 40_000, { acceptedAt: new Date() }),
    ]);
    prisma.order.findUnique.mockResolvedValue(order);

    await expect(service.finalisePeachPreauthOrder('O1')).resolves.toBe(false);
    expect(rails.capturePreauth).not.toHaveBeenCalled();
    expect(rails.reversePreauth).not.toHaveBeenCalled();
  });

  it('an open Order child deferral never makes a partial RV call', async () => {
    const { service, rails } = makeService();
    const r = await service.refundOnRail(
      {
        id: 'TX-B',
        orderId: 'O1',
        paymentProvider: PaymentProvider.PEACH,
        gatewayPaymentId: 'PA-SHARED',
        gatewayMerchantRef: null,
        peachPreauthAuthorisedAt: new Date(),
        peachPreauthCapturedAt: null,
        peachPreauthReversedAt: null,
      },
      40_000,
    );
    expect(r).toMatchObject({
      success: true,
      reversed: false,
      resultCode: 'PA_FINALISATION_PENDING',
    });
    expect(rails.reversePreauth).not.toHaveBeenCalled();
    expect(rails.refund).not.toHaveBeenCalled();
  });

  it('accepting an Order child defers capture until finalisation after stamping', async () => {
    const { service, prisma, zohoBooks } = makeService();
    const before = child('TX-A', 60_000);
    prisma.transaction.findUnique
      .mockResolvedValueOnce(before)
      .mockResolvedValueOnce({ ...before, acceptedAt: new Date() })
      .mockResolvedValueOnce({
        ...before,
        acceptedAt: new Date(),
        peachPreauthCapturedAt: new Date(),
        peachPreauthCaptureId: 'CP-ONE',
      });
    prisma.user.findUnique.mockResolvedValue({ id: 'S1' });
    const capture = jest
      .spyOn(service as never, 'capturePreauthOnAccept' as never)
      .mockResolvedValue(undefined as never);
    const stamp = jest
      .spyOn(service as never, '_stampAcceptAndBook' as never)
      .mockResolvedValue({
        acceptedAt: new Date(),
        dispatchDeadlineAt: new Date(),
      } as never);
    const finalise = jest
      .spyOn(service, 'finalisePeachPreauthOrder')
      .mockResolvedValue(true);

    await service.acceptTransaction('TX-A', 'S1');

    expect(capture).not.toHaveBeenCalled();
    expect(stamp).toHaveBeenCalledTimes(1);
    expect(finalise).toHaveBeenCalledWith('O1');
    expect(stamp.mock.invocationCallOrder[0]).toBeLessThan(
      finalise.mock.invocationCallOrder[0],
    );
    expect(zohoBooks.createBuyerInvoice).not.toHaveBeenCalled();
  });

  it('a stale grouped child is closed without an RV, then triggers finalisation', async () => {
    const { service, prisma, rails } = makeService();
    const stale = {
      ...child('TX1', 100_000),
      listingId: 'L1',
      quantity: 1,
      shippingMethod: 'COURIER',
      listing: {
        id: 'L1',
        title: 'Test listing',
        trackInventory: false,
        listingType: 'BUY_NOW',
      },
      buyer: {
        email: 'buyer@example.com',
        firstName: 'Buyer',
        phone: null,
        username: 'buyer',
      },
      seller: {
        email: 'seller@example.com',
        firstName: 'Seller',
        phone: null,
        username: 'seller',
      },
    };
    const finalise = jest
      .spyOn(service, 'finalisePeachPreauthOrder')
      .mockResolvedValue(true);

    await expect(
      (service as any).releaseStalePreauth(stale),
    ).resolves.toBe(true);

    expect(rails.reversePreauth).not.toHaveBeenCalled();
    const claimData = prisma.transaction.updateMany.mock.calls[0][0].data;
    expect(claimData.paymentStatus).toBe('REFUNDED');
    expect(claimData.peachPreauthReversedAt).toBeUndefined();
    expect(finalise).toHaveBeenCalledWith('O1');
  });

  it('the scheduled retry scans open order PAs and finalises each one', async () => {
    const { service, prisma } = makeService();
    prisma.transaction.findMany.mockResolvedValue([
      { orderId: 'O1' },
      { orderId: 'O2' },
    ]);
    const finalise = jest
      .spyOn(service, 'finalisePeachPreauthOrder')
      .mockResolvedValue(false);

    await (service as any).retryPendingPreauthFinalisations();

    expect(finalise.mock.calls).toEqual([['O1'], ['O2']]);
  });

  it('a seller rejection commits the child, sends no RV, then triggers basket finalisation', async () => {
    const { service, prisma, rails, tracking, notifications } = makeService();
    const tx = child('TX-A', 60_000, {
      listingId: 'L1',
      refundedAmount: 0,
      buyer: {
        email: 'buyer@example.com',
        firstName: 'Buyer',
        phone: null,
        username: 'buyer',
        bankAccountHolder: null,
        bankAccountNumber: null,
        bankBranchCode: null,
      },
    });
    prisma.transaction.findUnique.mockResolvedValue(tx);
    prisma.user.findUnique.mockResolvedValue({ id: 'S1' });
    prisma.listing.findUnique.mockResolvedValue({
      trackInventory: false,
      listingType: 'BUY_NOW',
    });
    const finalise = jest
      .spyOn(service, 'finalisePeachPreauthOrder')
      .mockResolvedValue(true);

    await service.rejectTransaction('TX-A', 'S1', 'Item is no longer available');

    expect(rails.reversePreauth).not.toHaveBeenCalled();
    expect(prisma.transaction.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'TX-A' },
        data: expect.objectContaining({ paymentStatus: 'REFUNDED' }),
      }),
    );
    expect(finalise).toHaveBeenCalledWith('O1');
    expect(tracking.recordInternal).toHaveBeenCalled();
    expect(notifications.saleRejectedBuyer).toHaveBeenCalledWith(
      expect.objectContaining({ preauthReleased: true }),
    );
  });
});
