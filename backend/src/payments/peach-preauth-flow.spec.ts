jest.mock('meilisearch', () => ({ Meilisearch: class {} }));

import { PaymentProvider } from '@prisma/client';
import { TransactionsService } from './transactions.service';
import { FeeCalculator } from './fee.calculator';

function makeService() {
  const prisma = {
    order: { findUnique: jest.fn() },
    transaction: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn().mockResolvedValue([]),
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
    $transaction: jest.fn(),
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

describe('multi-item Peach PA - per-seller partial capture and reversal', () => {
  const sharedOpen = (over: Record<string, unknown> = {}) =>
    openPreauthTx({
      orderId: 'O1',
      buyerTotal: 60_000,
      gatewayPaymentId: 'PA-SHARED',
      gatewayMerchantRef: null,
      peachPreauthAuthorisedAt: new Date('2026-12-14T10:00:00Z'),
      peachPreauthCapturedAt: null,
      peachPreauthCaptureId: null,
      peachPreauthReversedAt: null,
      peachPreauthReverseId: null,
      ...over,
    });

  it('captures only the accepting child share against the shared PA id', async () => {
    const { service, prisma, rails } = makeService();
    rails.capturePreauth
      .mockResolvedValueOnce({ success: true, id: 'CP-A' })
      .mockResolvedValueOnce({ success: true, id: 'CP-B' });

    const a = sharedOpen({ id: 'TX-A', buyerTotal: 60_000 });
    const b = sharedOpen({ id: 'TX-B', buyerTotal: 40_000 });
    await (service as any).capturePreauthOnAccept(a);
    await (service as any).capturePreauthOnAccept(b);

    expect(rails.capturePreauth.mock.calls).toEqual([
      [PaymentProvider.PEACH, 'PA-SHARED', 60_000],
      [PaymentProvider.PEACH, 'PA-SHARED', 40_000],
    ]);
    expect(prisma.transaction.update).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: { id: 'TX-A' },
        data: expect.objectContaining({ peachPreauthCaptureId: 'CP-A' }),
      }),
    );
    expect(prisma.transaction.update).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        where: { id: 'TX-B' },
        data: expect.objectContaining({ peachPreauthCaptureId: 'CP-B' }),
      }),
    );
  });

  it('reverses each declined child by its own share; all declines sum to the order total', async () => {
    const { service, rails } = makeService();
    rails.reversePreauth
      .mockResolvedValueOnce({ success: true, id: 'RV-A' })
      .mockResolvedValueOnce({ success: true, id: 'RV-B' })
      .mockResolvedValueOnce({ success: true, id: 'RV-C' });
    const shares = [60_000, 40_000, 25_000];

    for (const [i, amount] of shares.entries()) {
      await service.refundOnRail(
        {
          id: `TX-${i}`,
          orderId: 'O1',
          paymentProvider: PaymentProvider.PEACH,
          gatewayPaymentId: 'PA-SHARED',
          gatewayMerchantRef: null,
          peachPreauthAuthorisedAt: new Date(),
          peachPreauthCapturedAt: null,
          peachPreauthReversedAt: null,
        } as never,
        amount,
      );
    }

    expect(rails.reversePreauth.mock.calls).toEqual([
      [PaymentProvider.PEACH, 'PA-SHARED', 60_000],
      [PaymentProvider.PEACH, 'PA-SHARED', 40_000],
      [PaymentProvider.PEACH, 'PA-SHARED', 25_000],
    ]);
    expect(shares.reduce((a, b) => a + b, 0)).toBe(125_000);
    expect(rails.refund).not.toHaveBeenCalled();
  });

  it('recovers a lost partial CP using the ORDER reference + exact share and excludes sibling capture ids', async () => {
    const { service, prisma, rails } = makeService();
    prisma.order.findUnique.mockResolvedValue({
      gatewayMerchantRef: 'ORD-O1-current',
    });
    prisma.transaction.findMany.mockResolvedValue([
      { peachPreauthCaptureId: 'CP-SIBLING', peachPreauthReverseId: null },
      { peachPreauthCaptureId: null, peachPreauthReverseId: 'RV-SIBLING' },
    ]);
    rails.capturePreauth.mockResolvedValue({
      success: false,
      resultCode: 'duplicate',
    });
    rails.findSuccessfulPreauthTransaction.mockResolvedValue({ id: 'CP-A' });

    await (service as any).capturePreauthOnAccept(sharedOpen());

    expect(prisma.order.findUnique).toHaveBeenCalledWith({
      where: { id: 'O1' },
      select: { gatewayMerchantRef: true },
    });
    expect(prisma.transaction.findMany).toHaveBeenCalledWith({
      where: { orderId: 'O1', id: { not: 'TX1' } },
      select: { peachPreauthCaptureId: true, peachPreauthReverseId: true },
    });
    expect(rails.findSuccessfulPreauthTransaction).toHaveBeenCalledWith(
      'ORD-O1-current',
      'CP',
      {
        amountCents: 60_000,
        referencedId: 'PA-SHARED',
        excludeIds: ['CP-SIBLING'],
      },
    );
    expect(prisma.transaction.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ peachPreauthCaptureId: 'CP-A' }),
      }),
    );
  });

  it('recovers a lost partial RV by its own share and excludes sibling reversal ids', async () => {
    const { service, prisma, rails } = makeService();
    prisma.order.findUnique.mockResolvedValue({
      gatewayMerchantRef: 'ORD-O1-current',
    });
    prisma.transaction.findMany.mockResolvedValue([
      { peachPreauthCaptureId: 'CP-SIBLING', peachPreauthReverseId: null },
      { peachPreauthCaptureId: null, peachPreauthReverseId: 'RV-SIBLING' },
    ]);
    rails.reversePreauth.mockResolvedValue({
      success: false,
      resultCode: 'already reversed',
    });
    rails.findSuccessfulPreauthTransaction.mockResolvedValue({ id: 'RV-B' });

    await service.refundOnRail(
      {
        id: 'TX-B',
        orderId: 'O1',
        paymentProvider: PaymentProvider.PEACH,
        gatewayPaymentId: 'PA-SHARED',
        gatewayMerchantRef: null,
        peachPreauthAuthorisedAt: new Date(),
        peachPreauthCapturedAt: null,
        peachPreauthReversedAt: null,
      } as never,
      40_000,
    );

    expect(rails.findSuccessfulPreauthTransaction).toHaveBeenCalledWith(
      'ORD-O1-current',
      'RV',
      {
        amountCents: 40_000,
        referencedId: 'PA-SHARED',
        excludeIds: ['RV-SIBLING'],
      },
    );
    expect(prisma.transaction.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ peachPreauthReverseId: 'RV-B' }),
      }),
    );
  });

  it('issues a buyer invoice for a captured order child only after acceptance is stamped', async () => {
    const { service, prisma, zohoBooks } = makeService();
    const before = sharedOpen({ id: 'TX-A' });
    const afterCapture = {
      ...before,
      acceptedAt: new Date(),
      peachPreauthCapturedAt: new Date(),
      peachPreauthCaptureId: 'CP-A',
    };
    prisma.transaction.findUnique
      .mockResolvedValueOnce(before)
      .mockResolvedValueOnce(afterCapture);
    prisma.user.findUnique.mockResolvedValue({ id: 'S1' });
    jest
      .spyOn(service as never, 'capturePreauthOnAccept' as never)
      .mockResolvedValue(undefined as never);
    const stamp = jest
      .spyOn(service as never, '_stampAcceptAndBook' as never)
      .mockResolvedValue({
        acceptedAt: new Date(),
        dispatchDeadlineAt: new Date(),
      } as never);

    await service.acceptTransaction('TX-A', 'S1');

    expect(stamp).toHaveBeenCalledTimes(1);
    expect(zohoBooks.createBuyerInvoice).toHaveBeenCalledWith('TX-A');
    expect(zohoBooks.createOrderBuyerInvoice).not.toHaveBeenCalled();
  });

  it('does not invoice a single-item PA via the order-child path', async () => {
    const { service, prisma, zohoBooks } = makeService();
    const before = openPreauthTx();
    prisma.transaction.findUnique
      .mockResolvedValueOnce(before)
      .mockResolvedValueOnce({
        ...before,
        acceptedAt: new Date(),
        peachPreauthCapturedAt: new Date(),
        peachPreauthCaptureId: 'CP1',
      });
    prisma.user.findUnique.mockResolvedValue({ id: 'S1' });
    jest
      .spyOn(service as never, 'capturePreauthOnAccept' as never)
      .mockResolvedValue(undefined as never);
    jest
      .spyOn(service as never, '_stampAcceptAndBook' as never)
      .mockResolvedValue({
        acceptedAt: new Date(),
        dispatchDeadlineAt: new Date(),
      } as never);

    await service.acceptTransaction('TX1', 'S1');

    expect(zohoBooks.createBuyerInvoice).not.toHaveBeenCalled();
  });
});
