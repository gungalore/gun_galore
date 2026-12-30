import { ZohoBooksService } from './zoho-books.service';

/**
 * Zoho accounting for a multi-item order when only some sellers fulfil.
 *
 * Immediate-charge Orders have ONE buyer invoice on the Order. A seller
 * declining under that flow refunds their child Transaction, so their item,
 * delivery and allocated Platform Fee must be credited against the PARENT
 * invoice. A multi-item Peach PA instead invoices only each captured child;
 * a declined PA child was never captured and must never be invoiced.
 */
function creditHarness(tx: Record<string, unknown> | null) {
  const requests: { method: string; path: string; payload: any }[] = [];
  const prisma = {
    transaction: {
      findUnique: jest.fn().mockResolvedValue(tx),
      update: jest.fn().mockResolvedValue({}),
    },
  };
  const request = jest.fn(async (method: string, path: string, payload: any) => {
    requests.push({ method, path, payload });
    if (path === '/creditnotes') {
      return { creditnote: { creditnote_id: 'CN-1', creditnote_number: 'CN-0001' } };
    }
    return {};
  });
  const svc = Object.create(ZohoBooksService.prototype) as ZohoBooksService;
  Object.assign(svc as unknown as Record<string, unknown>, {
    logger: { log: jest.fn(), warn: jest.fn(), error: jest.fn() },
    prisma,
    isEnabled: () => true,
    ensureContact: jest.fn().mockResolvedValue('CONTACT-BUYER'),
    resolveAccountId: jest.fn(async (names: string[]) => {
      if (names.includes('Client Funds Payable (Trust)')) return 'ACCOUNT-TRUST';
      if (names.includes('Success Fee Revenue')) return 'ACCOUNT-FEE';
      if (names.includes('Shipping Handling Revenue')) {
        return 'ACCOUNT-HANDLING';
      }
      return null;
    }),
    request,
    markFailed: jest.fn(),
  });
  return { svc, prisma, requests };
}

function orderChild(over: Record<string, unknown> = {}) {
  return {
    id: 'TX1',
    orderId: 'O1',
    buyerId: 'B1',
    buyer: { id: 'B1', email: 'buyer@example.com' },
    listing: { title: 'Rifle scope', referenceNumber: 'UM001' },
    zohoBuyerInvoiceId: null,
    order: { id: 'O1', zohoBuyerInvoiceId: 'INV-ORDER' },
    buyerTotal: 12_000,
    processingFee: 1_200,
    shippingHandlingCents: 0,
    refundedAmount: 6_000,
    zohoBuyerCreditNoteCents: 0,
    ...over,
  };
}

describe('Zoho order-level refund credits', () => {
  it('credits a declined immediate-charge order line against its parent Order invoice', async () => {
    const { svc, prisma, requests } = creditHarness(orderChild());

    await svc.createBuyerCreditNote('TX1', 6_000, 'Seller rejected the sale');

    const create = requests.find((r) => r.path === '/creditnotes')!;
    expect(create).toBeDefined();
    // R60 refund: R54 principal (item + delivery) + R6 allocated Platform Fee.
    expect(create.payload.line_items).toEqual([
      expect.objectContaining({ rate: 54, account_id: 'ACCOUNT-TRUST' }),
      expect.objectContaining({ rate: 6, account_id: 'ACCOUNT-FEE' }),
    ]);
    const apply = requests.find((r) => r.path === '/creditnotes/CN-1/invoices')!;
    expect(apply).toBeDefined();
    expect(apply.payload).toEqual({
      invoices: [{ invoice_id: 'INV-ORDER', amount_applied: 60 }],
    });
    expect(prisma.transaction.update).toHaveBeenCalledWith({
      where: { id: 'TX1' },
      data: expect.objectContaining({
        zohoBuyerCreditNoteId: 'CN-1',
        zohoBuyerCreditNoteCents: 6_000,
      }),
    });
  });

  it('reverses the delivery margin proportionally out of delivery income on a seller-paid Marketplace refund', async () => {
    const { svc, requests } = creditHarness(
      orderChild({
        buyerTotal: 12_000,
        processingFee: 0,
        shippingHandlingCents: 1_200,
      }),
    );

    await svc.createBuyerCreditNote('TX1', 6_000, 'Seller rejected the sale');

    const create = requests.find((r) => r.path === '/creditnotes')!;
    expect(create.payload.line_items).toEqual([
      expect.objectContaining({
        name: 'Item (seller principal) and courier freight — refunded',
        rate: 54,
        account_id: 'ACCOUNT-TRUST',
      }),
      expect.objectContaining({
        name: expect.stringContaining('Shipping handling — reversed'),
        rate: 6,
        account_id: 'ACCOUNT-HANDLING',
      }),
    ]);
    expect(
      create.payload.line_items.reduce(
        (sum: number, line: { rate: number }) => sum + line.rate,
        0,
      ),
    ).toBe(60);
    expect(
      create.payload.line_items.some(
        (line: { name: string }) => /platform fee/i.test(line.name),
      ),
    ).toBe(false);
  });

  it('reverses the full delivery margin on a full seller-paid Marketplace refund', async () => {
    const { svc, requests } = creditHarness(
      orderChild({
        buyerTotal: 12_000,
        processingFee: 0,
        shippingHandlingCents: 1_200,
      }),
    );

    await svc.createBuyerCreditNote('TX1', 12_000, 'Seller cancelled');

    const create = requests.find((r) => r.path === '/creditnotes')!;
    expect(create.payload.line_items).toEqual([
      expect.objectContaining({ rate: 108, account_id: 'ACCOUNT-TRUST' }),
      expect.objectContaining({ rate: 12, account_id: 'ACCOUNT-HANDLING' }),
    ]);
  });

  it('prefers a captured PA child invoice over the parent when both exist', async () => {
    const { svc, requests } = creditHarness(
      orderChild({ zohoBuyerInvoiceId: 'INV-CHILD' }),
    );
    await svc.createBuyerCreditNote('TX1', 6_000, 'Buyer cancelled');
    const apply = requests.find((r) => r.path === '/creditnotes/CN-1/invoices')!;
    expect(apply.payload).toEqual({
      invoices: [{ invoice_id: 'INV-CHILD', amount_applied: 60 }],
    });
  });

  it('does nothing for a declined PA share that was never captured or invoiced', async () => {
    const { svc, requests } = creditHarness(
      orderChild({
        peachPreauthAuthorisedAt: new Date(),
        peachPreauthCapturedAt: null,
        order: { id: 'O1', zohoBuyerInvoiceId: null },
      }),
    );
    await svc.createBuyerCreditNote('TX1', 6_000, 'Seller rejected');
    expect(requests).toHaveLength(0);
  });
});

describe('captured PA Order children raise their own invoice only after capture', () => {
  it('does not reach buyer-invoice creation for an authorised-only PA child', async () => {
    const ensureContact = jest.fn();
    const svc = Object.create(ZohoBooksService.prototype) as ZohoBooksService;
    Object.assign(svc as unknown as Record<string, unknown>, {
      isEnabled: () => true,
      ensureContact,
      logger: { log: jest.fn(), warn: jest.fn(), error: jest.fn() },
      prisma: {
        transaction: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'TX1',
            orderId: 'O1',
            peachPreauthAuthorisedAt: new Date(),
            peachPreauthCapturedAt: null,
          }),
        },
      },
    });
    await svc.createBuyerInvoice('TX1');
    expect(ensureContact).not.toHaveBeenCalled();
  });

  it('proceeds past the order-child guard once the PA child is captured', async () => {
    const ensureContact = jest.fn().mockResolvedValue(null);
    const markFailed = jest.fn();
    const svc = Object.create(ZohoBooksService.prototype) as ZohoBooksService;
    Object.assign(svc as unknown as Record<string, unknown>, {
      isEnabled: () => true,
      ensureContact,
      markFailed,
      logger: { log: jest.fn(), warn: jest.fn(), error: jest.fn() },
      prisma: {
        transaction: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'TX1',
            orderId: 'O1',
            buyerId: 'B1',
            buyer: { id: 'B1', email: 'buyer@example.com' },
            peachPreauthAuthorisedAt: new Date(),
            peachPreauthCapturedAt: new Date(),
          }),
        },
      },
    });
    await svc.createBuyerInvoice('TX1');
    // It reached the contact lookup instead of the old unconditional
    // order-child early return. The null contact then fails safe via markFailed.
    expect(ensureContact).toHaveBeenCalledWith('B1', 'buyer@example.com');
    expect(markFailed).toHaveBeenCalled();
  });
});
