import { ZohoBooksService } from './zoho-books.service';

/**
 * ────────────────────────────────────────────────────────────────────────────
 * ONE BUYER INVOICE FOR A MULTI-ITEM ORDER (2026-11-27).
 *
 * Item line per item, ONE gross delivery line per seller courier booking, and
 * the total must equal order.buyerTotal. Seller-paid Marketplace sales have no
 * buyer fee line. Order children are explicitly excluded from the
 * single-transaction buyer-invoice path so the buyer is never billed twice.
 * ────────────────────────────────────────────────────────────────────────────
 */

function makeService(order?: Record<string, unknown> | null) {
  const requests: { method: string; path: string; payload: unknown }[] = [];
  const orderUpdates: { id: string; data: Record<string, unknown> }[] = [];
  const handlingMarks: unknown[] = [];
  let orderState: Record<string, unknown> | null = order ? { ...order } : null;
  const prisma = {
    order: {
      findUnique: jest.fn(async () => orderState),
      update: jest.fn(
        async (args: { where: { id: string }; data: Record<string, unknown> }) => {
          orderUpdates.push({ id: args.where.id, data: args.data });
          if (orderState) orderState = { ...orderState, ...args.data };
          return {};
        },
      ),
    },
    transaction: {
      findUnique: jest.fn().mockResolvedValue(null),
      updateMany: jest.fn(async (args: unknown) => {
        handlingMarks.push(args);
        return { count: 1 };
      }),
    },
    $transaction: jest.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
  };
  const svc = Object.create(ZohoBooksService.prototype) as ZohoBooksService;
  Object.assign(svc as unknown as Record<string, unknown>, {
    logger: { log: jest.fn(), warn: jest.fn(), error: jest.fn() },
    prisma,
    isEnabled: () => true,
    ensureContact: jest.fn().mockResolvedValue('CONTACT-1'),
    resolveAccountId: jest.fn(async (names: string[]) => {
      if (names.includes('Client Funds Payable (Trust)')) return 'ACCOUNT-CFP';
      if (names.includes('Success Fee Revenue')) return 'ACCOUNT-FEE';
      if (names.includes('Shipping Handling Revenue')) {
        return 'ACCOUNT-HANDLING';
      }
      return null;
    }),
    request: jest.fn(async (method: string, path: string, payload: unknown) => {
      requests.push({ method, path, payload });
      if (path === '/invoices') {
        return { invoice: { invoice_id: 'INV-1', invoice_number: 'INV-0001' } };
      }
      return {};
    }),
  });
  return { svc, prisma, requests, orderUpdates, handlingMarks };
}

const ORDER = {
  id: 'O1',
  orderReference: 'GG-ORD-1',
  buyerTotal: 39_900, // 10,000 + 20,000 items + 9,000 carrier + 900 delivery margin
  processingFee: 0,
  zohoBuyerInvoiceId: null,
  buyer: { id: 'BUYER', email: 'buyer@example.co.za' },
  transactions: [
    {
      id: 'TX1',
      listingPrice: 10_000,
      shippingCost: 9_000,
      shippingHandlingCents: 900,
      listing: { title: 'Rifle scope' },
      seller: { username: 'scope_seller' },
    },
    {
      id: 'TX2',
      listingPrice: 20_000,
      shippingCost: 0,
      shippingHandlingCents: 0,
      listing: { title: 'Range bag' },
      seller: { username: 'bag_seller' },
    },
  ],
};

describe('createOrderBuyerInvoice', () => {
  it('raises ONE seller-paid Marketplace invoice with seller-principal items and two consolidated delivery lines', async () => {
    const { svc, requests, orderUpdates, handlingMarks } = makeService(ORDER);
    const handling = jest
      .spyOn(svc, 'createHandlingJournal')
      .mockResolvedValue(undefined);

    await svc.createOrderBuyerInvoice('O1');

    const create = requests.find(
      (r) => r.method === 'POST' && r.path === '/invoices',
    );
    expect(create).toBeDefined();
    const payload = create!.payload as {
      line_items: { name: string; rate: number }[];
    };
    // 2 seller-principal items + one consolidated Shipping line + one
    // consolidated Shipping handling line. No buyer Success Fee.
    expect(payload.line_items).toHaveLength(4);
    const rates = payload.line_items.map((l) => l.rate);
    expect(rates).toEqual([100, 200, 90, 9]); // R100 + R200 + R90 + R9 = R399
    expect(rates.reduce((sum, r) => sum + Math.round(r * 100), 0)).toBe(
      ORDER.buyerTotal,
    );
    // Shipping and handling are each one ordered line, not one per item.
    expect(
      payload.line_items.filter((l) => /^Shipping \*$/.test(l.name)),
    ).toHaveLength(1);
    expect(
      payload.line_items.filter((l) => /^Shipping handling \*\*$/.test(l.name)),
    ).toHaveLength(1);
    expect(payload.line_items.some((l) => /success fee/i.test(l.name))).toBe(false);
    expect(payload.line_items[0].name).toBe(
      'Rifle scope — Seller principal',
    );
    expect(handling).not.toHaveBeenCalled();
    expect(handlingMarks).toEqual([
      expect.objectContaining({
        where: {
          orderId: 'O1',
          shippingHandlingCents: { gt: 0 },
          zohoHandlingIncludedAt: null,
        },
        data: { zohoHandlingIncludedAt: expect.any(Date) },
      }),
    ]);

    // The order stores the invoice id, then the emailed-once stamp.
    expect(orderUpdates[0]).toEqual({
      id: 'O1',
      data: { zohoBuyerInvoiceId: 'INV-1' },
    });
    expect(orderUpdates.at(-1)).toEqual({
      id: 'O1',
      data: { zohoBuyerInvoiceEmailedAt: expect.any(Date) },
    });
    // Marked sent + emailed through Books, not left as a draft.
    expect(requests.map((r) => r.path)).toEqual(
      expect.arrayContaining(['/invoices', '/invoices/INV-1/status/sent', '/invoices/INV-1/email']),
    );
    const email = requests.find((r) => r.path === '/invoices/INV-1/email');
    expect(email?.payload).toEqual({
      send_from_org_email_id: false,
      to_mail_ids: ['buyer@example.co.za'],
      subject: 'Your ALL Outdoor invoice',
      body: 'Thank you for your order GG-ORD-1. Your invoice is attached.',
    });
    handling.mockRestore();
  });

  it('is idempotent: an order that already has an invoice is not re-created', async () => {
    const { svc, requests } = makeService({
      ...ORDER,
      zohoBuyerInvoiceId: 'INV-EXISTING',
    });
    await svc.createOrderBuyerInvoice('O1');
    expect(requests).toHaveLength(0);
  });

  it('keeps rendering the old buyer-paid Platform Fee for a legacy order snapshot', async () => {
    const legacy = {
      ...ORDER,
      buyerTotal: 42_000,
      processingFee: 3_000,
      transactions: ORDER.transactions.map((tx) => ({
        ...tx,
        shippingHandlingCents: 0,
      })),
    };
    const { svc, requests } = makeService(legacy);
    const handling = jest
      .spyOn(svc, 'createHandlingJournal')
      .mockResolvedValue(undefined);

    await svc.createOrderBuyerInvoice('O1');

    const create = requests.find(
      (r) => r.method === 'POST' && r.path === '/invoices',
    );
    const payload = create!.payload as {
      line_items: { name: string; rate: number; account_id: string }[];
      notes: string;
    };
    expect(payload.line_items).toHaveLength(4);
    expect(payload.line_items.at(-1)).toMatchObject({
      name: 'Platform Fee **',
      rate: 30,
      account_id: 'ACCOUNT-FEE',
    });
    expect(payload.notes).toContain('Principal supply');
    expect(payload.notes).toContain('Seller principal supply');
    expect(handling).not.toHaveBeenCalled();
    handling.mockRestore();
  });

  it('fails closed when the invoice lines do not foot to order.buyerTotal', async () => {
    const { svc, requests } = makeService({ ...ORDER, buyerTotal: 41_999 });
    await svc.createOrderBuyerInvoice('O1');
    expect(requests.filter((r) => r.path === '/invoices')).toHaveLength(0);
  });

  it('leaves an order invoice unstamped when Zoho rejects the email, then sends it on retry', async () => {
    const { svc, requests, orderUpdates } = makeService({
      ...ORDER,
      zohoBuyerInvoiceId: 'INV-1',
    });
    const request = (svc as unknown as { request: jest.Mock }).request;
    request.mockImplementationOnce(
      async (method: string, path: string, payload: unknown) => {
        requests.push({ method, path, payload });
        throw new Error('sender not verified');
      },
    );

    await svc.emailOrderBuyerInvoiceIfNeeded('O1');
    expect(
      requests.filter((r) => r.path === '/invoices/INV-1/email'),
    ).toHaveLength(1);
    expect(orderUpdates).toHaveLength(0);

    await svc.emailOrderBuyerInvoiceIfNeeded('O1');
    expect(
      requests.filter((r) => r.path === '/invoices/INV-1/email'),
    ).toHaveLength(2);
    expect(orderUpdates.at(-1)).toEqual({
      id: 'O1',
      data: { zohoBuyerInvoiceEmailedAt: expect.any(Date) },
    });

    await svc.emailOrderBuyerInvoiceIfNeeded('O1');
    expect(
      requests.filter((r) => r.path === '/invoices/INV-1/email'),
    ).toHaveLength(2);
  });

  it('retries a paid order invoice that never got its email stamp', async () => {
    const requests: { method: string; path: string; payload: unknown }[] = [];
    const order: Record<string, unknown> = {
      ...ORDER,
      zohoBuyerInvoiceId: 'INV-1',
      zohoBuyerInvoiceEmailedAt: null,
      paidAt: new Date(),
    };
    const orderUpdate = jest.fn(async (args: { data: Record<string, unknown> }) => {
      Object.assign(order, args.data);
      return {};
    });
    const db = {
      transaction: { findMany: jest.fn().mockResolvedValue([]) },
      sellerCharge: { findMany: jest.fn().mockResolvedValue([]) },
      order: {
        findMany: jest.fn().mockResolvedValue([{ id: 'O1' }]),
        findUnique: jest.fn(async () => order),
        update: orderUpdate,
      },
    };
    const svc = Object.create(ZohoBooksService.prototype) as ZohoBooksService;
    Object.assign(svc as unknown as Record<string, unknown>, {
      logger: { log: jest.fn(), warn: jest.fn(), error: jest.fn() },
      prisma: db,
      isEnabled: () => true,
      request: jest.fn(async (method: string, path: string, payload: unknown) => {
        requests.push({ method, path, payload });
        return {};
      }),
    });

    await svc.retryFailedRevenueDocs();

    expect(db.order.findMany).toHaveBeenCalledWith({
      where: {
        paidAt: { not: null },
        zohoBuyerInvoiceId: { not: null },
        zohoBuyerInvoiceEmailedAt: null,
      },
      select: { id: true },
      take: 25,
    });
    const email = requests.find((r) => r.path === '/invoices/INV-1/email');
    expect(email?.payload).toEqual(
      expect.objectContaining({ to_mail_ids: ['buyer@example.co.za'] }),
    );
    expect(orderUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'O1' },
        data: { zohoBuyerInvoiceEmailedAt: expect.any(Date) },
      }),
    );
  });
});

describe('createBuyerInvoice — order children never invoice themselves', () => {
  it('returns early when the transaction belongs to an order', async () => {
    const { svc, prisma, requests } = makeService();
    prisma.transaction.findUnique.mockResolvedValue({
      id: 'TX1',
      orderId: 'O1',
      zohoBuyerInvoiceId: null,
    });
    await svc.createBuyerInvoice('TX1');
    expect(requests).toHaveLength(0);
    expect(prisma.order.update).not.toHaveBeenCalled();
  });
});
