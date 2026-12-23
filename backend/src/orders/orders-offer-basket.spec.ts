// Regression coverage for accepted BUY_NOW offers paid in a basket.
//
// These tests deliberately drive the real createOrderCheckout() and its shared
// reserveAndCreateLine() core against a small in-memory Prisma double. A stubbed
// line core would miss the highest-risk regressions here: forgetting to forward
// offerId, charging Listing.price instead of the accepted offer, or applying
// the accepted quantity a second time.

jest.mock('meilisearch', () => ({ Meilisearch: class {} }));
jest.mock('../payments/payment-mode', () => ({
  PAYMENT_MODE: 'paygate',
  PAYMENTS_LIVE: true,
  assertPaymentsLive: () => undefined,
  assertCartCheckoutLive: () => undefined,
}));

import { TransactionsService } from '../payments/transactions.service';
import { FeeCalculator } from '../payments/fee.calculator';

type Row = Record<string, any>;

const BUYER = 'B1';
const MINUTE = 60_000;
const inMinutes = (minutes: number) => new Date(Date.now() + minutes * MINUTE);

function listing(over: Row = {}): Row {
  return {
    id: 'L1',
    sellerId: 'S1',
    listingType: 'BUY_NOW',
    status: 'ACTIVE',
    endedAt: null,
    expiresAt: null,
    currentBid: null,
    currentBidderId: null,
    price: 10_000,
    sellerAskCents: 10_000,
    isFirearm: false,
    collectionOnly: false,
    requiresPapers: false,
    isExperience: false,
    isDealListing: false,
    trackInventory: false,
    quantityAvailable: 1,
    quantityReserved: 0,
    passFeeToBuyer: true,
    shippingMethods: ['COURIER', 'PRIVATE_ARRANGE'],
    categorySlug: 'camping-outdoor--tents',
    province: 'GAUTENG',
    publicLocality: 'Johannesburg',
    seller: { sellerTier: 'STANDARD', kycStatus: 'VERIFIED' },
    ...over,
  };
}

function offer(over: Row = {}): Row {
  return {
    id: 'O1',
    listingId: 'L1',
    buyerId: BUYER,
    status: 'ACCEPTED',
    offerAmount: 80_000,
    counterAmount: null,
    quantity: 1,
    expiresAt: inMinutes(20),
    transactionId: null,
    ...over,
  };
}

/** Prisma-like matching for the small where shapes this flow uses. */
function matches(row: Row, where: Row = {}): boolean {
  return Object.entries(where).every(([key, expected]) => {
    const actual = row[key];
    if (expected === null) return actual === null || actual === undefined;
    if (expected instanceof Date) {
      return actual instanceof Date && actual.getTime() === expected.getTime();
    }
    if (expected && typeof expected === 'object' && !Array.isArray(expected)) {
      if ('in' in expected) return expected.in.includes(actual);
      if ('gt' in expected) return actual > expected.gt;
      if ('gte' in expected) return actual >= expected.gte;
      if ('lt' in expected) return actual < expected.lt;
      if ('lte' in expected) return actual <= expected.lte;
      if ('not' in expected) return actual !== expected.not;
    }
    return actual === expected;
  });
}

/** Apply the set/increment/decrement data used by these checkout paths. */
function applyData(row: Row, data: Row): void {
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined) continue;
    if (value && typeof value === 'object' && !(value instanceof Date)) {
      if ('increment' in value) row[key] = (row[key] ?? 0) + value.increment;
      else if ('decrement' in value) row[key] = (row[key] ?? 0) - value.decrement;
      else if ('set' in value) row[key] = value.set;
      else row[key] = value;
    } else {
      row[key] = value;
    }
  }
}

function instantiate(prisma: any, shipping: Row = {}): TransactionsService {
  return new TransactionsService(
    prisma,
    new FeeCalculator(),
    {} as never,
    {} as never,
    {} as never,
    shipping as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
}

interface HarnessOptions {
  listings?: Row[];
  offers?: Row[];
  gatewayFails?: boolean;
  /** Simulate losing the guarded claim for one offer while earlier claims won. */
  failClaimOfferId?: string;
  shipping?: Row;
}

interface HarnessState {
  listings: Row[];
  offers: Row[];
  transactions: Row[];
  orders: Row[];
  orderLineItems: Row[];
  nextTx: number;
  nextOrder: number;
}

function makeHarness(options: HarnessOptions = {}) {
  let state: HarnessState = {
    listings: structuredClone(options.listings ?? []),
    offers: structuredClone(options.offers ?? []),
    transactions: [],
    orders: [],
    orderLineItems: [],
    nextTx: 0,
    nextOrder: 0,
  };

  const api: Row = {
    user: {
      findUnique: jest.fn(async () => ({
        id: BUYER,
        isBanned: false,
        accountClosedAt: null,
        email: 'buyer@example.test',
        username: 'buyer',
        phone: '+27821234567',
        phoneVerified: true,
        emailVerifiedAt: new Date('2026-01-01T00:00:00Z'),
      })),
    },
    listing: {
      findMany: jest.fn(async (args: Row) =>
        state.listings.filter((row) =>
          matches(row, { id: args.where?.id }),
        ),
      ),
      findUnique: jest.fn(async (args: Row) => {
        const row = state.listings.find((l) => l.id === args.where?.id);
        return row
          ? {
              ...row,
              category: { slug: row.categorySlug },
            }
          : null;
      }),
      update: jest.fn(async (args: Row) => {
        const row = state.listings.find((l) => l.id === args.where?.id);
        if (!row) throw new Error(`listing.update missing ${args.where?.id}`);
        applyData(row, args.data);
        return row;
      }),
      updateMany: jest.fn(async (args: Row) => {
        const rows = state.listings.filter((row) =>
          matches(row, args.where),
        );
        rows.forEach((row) => applyData(row, args.data));
        return { count: rows.length };
      }),
    },
    offer: {
      findUnique: jest.fn(async (args: Row) =>
        state.offers.find((row) => row.id === args.where?.id) ?? null,
      ),
      findFirst: jest.fn(async () => null),
      findMany: jest.fn(async (args: Row) =>
        state.offers
          .filter((row) => matches(row, args.where))
          .map((row) => ({ ...row })),
      ),
      update: jest.fn(async (args: Row) => {
        const row = state.offers.find((o) => o.id === args.where?.id);
        if (!row) throw new Error(`offer.update missing ${args.where?.id}`);
        applyData(row, args.data);
        return row;
      }),
      updateMany: jest.fn(async (args: Row) => {
        if (
          options.failClaimOfferId &&
          args.where?.id === options.failClaimOfferId &&
          args.where?.status === 'ACCEPTED'
        ) {
          // The guarded claim lost a race after earlier claims in the same
          // transaction had already succeeded.
          return { count: 0 };
        }
        const rows = state.offers.filter((row) =>
          matches(row, args.where),
        );
        rows.forEach((row) => applyData(row, args.data));
        return { count: rows.length };
      }),
    },
    transaction: {
      create: jest.fn(async (args: Row) => {
        const row = {
          id: `TX${++state.nextTx}`,
          paidAt: null,
          paymentStatus: 'HELD',
          ...structuredClone(args.data),
        };
        state.transactions.push(row);
        return row;
      }),
      update: jest.fn(async (args: Row) => {
        const row = state.transactions.find((t) => t.id === args.where?.id);
        if (!row) throw new Error(`transaction.update missing ${args.where?.id}`);
        applyData(row, args.data);
        return row;
      }),
      updateMany: jest.fn(async (args: Row) => {
        const rows = state.transactions.filter((row) =>
          matches(row, args.where),
        );
        rows.forEach((row) => applyData(row, args.data));
        return { count: rows.length };
      }),
      deleteMany: jest.fn(async (args: Row) => {
        const keep: Row[] = [];
        let count = 0;
        for (const row of state.transactions) {
          if (matches(row, args.where)) count += 1;
          else keep.push(row);
        }
        state.transactions = keep;
        return { count };
      }),
    },
    order: {
      findFirst: jest.fn(async () => null),
      findUnique: jest.fn(async (args: Row) =>
        state.orders.find((o) => o.id === args.where?.id) ?? null,
      ),
      create: jest.fn(async (args: Row) => {
        const id = `ORD${++state.nextOrder}`;
        const { lineItems, ...rest } = args.data;
        const row = {
          id,
          paidAt: null,
          cancelledAt: null,
          ...structuredClone(rest),
        };
        state.orders.push(row);
        for (const li of lineItems?.create ?? []) {
          state.orderLineItems.push({ ...structuredClone(li), orderId: id });
        }
        return row;
      }),
      update: jest.fn(async (args: Row) => {
        const row = state.orders.find((o) => o.id === args.where?.id);
        if (!row) throw new Error(`order.update missing ${args.where?.id}`);
        applyData(row, args.data);
        return row;
      }),
      updateMany: jest.fn(async (args: Row) => {
        const rows = state.orders.filter((row) =>
          matches(row, args.where),
        );
        rows.forEach((row) => applyData(row, args.data));
        return { count: rows.length };
      }),
      deleteMany: jest.fn(async (args: Row) => {
        const doomed = state.orders.filter((row) =>
          matches(row, args.where),
        );
        const ids = new Set(doomed.map((o) => o.id));
        state.orders = state.orders.filter((o) => !ids.has(o.id));
        state.orderLineItems = state.orderLineItems.filter(
          (li) => !ids.has(li.orderId),
        );
        return { count: doomed.length };
      }),
    },
    adminAlert: { create: jest.fn(async () => ({})) },
  };

  api.$transaction = jest.fn(async (arg: unknown) => {
    if (Array.isArray(arg)) return Promise.all(arg);
    // Interactive transactions roll back all writes made through this double.
    const snapshot = structuredClone(state);
    try {
      return await (arg as (tx: Row) => unknown)(api);
    } catch (error) {
      state = snapshot;
      throw error;
    }
  });

  const service = instantiate(api, options.shipping ?? {});
  const gateway = jest
    .spyOn(
      service as unknown as {
        createGatewayCheckout: (...args: unknown[]) => unknown;
      },
      'createGatewayCheckout',
    )
    .mockImplementation(async () => {
      if (options.gatewayFails) throw new Error('gateway down');
      return {
        provider: 'OZOW',
        checkoutId: 'CHK1',
        redirectUrl: 'https://gateway.example/pay/CHK1',
        merchantReference: `ORD-${state.orders[0]?.id ?? 'NEW'}-nonce`,
      } as never;
    });

  return {
    service,
    prisma: api,
    gateway,
    getState: () => state,
  };
}

function cartLines(offerId = 'O-SHIRT') {
  return [
    {
      listingId: 'L-CAMP',
      shippingMethod: 'PRIVATE_ARRANGE' as const,
      quantity: 1,
    },
    {
      listingId: 'L-SHIRT',
      offerId,
      shippingMethod: 'PRIVATE_ARRANGE' as const,
      quantity: 99,
    },
  ];
}

function mixedListingsAndOffer() {
  return {
    listings: [
      listing({
        id: 'L-CAMP',
        price: 30_000,
        categorySlug: 'camping-outdoor--tents',
      }),
      listing({
        id: 'L-SHIRT',
        status: 'PAYMENT_PENDING',
        // Deliberately very different from the accepted R900 per item: the
        // listing price must never be used for an offer basket.
        price: 2_000_000,
        categorySlug: 'outdoor-clothing-footwear--jackets-and-shells',
        trackInventory: true,
        quantityAvailable: 0,
        quantityReserved: 2,
      }),
    ],
    offers: [
      offer({
        id: 'O-SHIRT',
        listingId: 'L-SHIRT',
        offerAmount: 80_000,
        counterAmount: 90_000,
        quantity: 2,
        expiresAt: inMinutes(20),
      }),
    ],
  };
}

describe('accepted BUY_NOW offer lines in a basket', () => {
  it('checks out an ordinary line plus a countered offer as ONE order, seller Success Fee and capture', async () => {
    const h = makeHarness(mixedListingsAndOffer());

    const result = await h.service.createOrderCheckout(
      BUYER,
      { buyerTermsAccepted: true, lines: cartLines() } as never,
      'https://x.test',
    );

    // Ordinary line: R300 at camping's 7% = R21.
    // Offer line: R900 counter × accepted quantity 2 = R1,800 at clothing's
    // 8% = R144. The client sent quantity 99 and is ignored.
    // One Success Fee for the seller = R165, deducted from the R2,100 payout;
    // the buyer pays only the R2,100 item total.
    expect(result.amountCents).toBe(210_000);
    expect(result.breakdown).toMatchObject({
      listingPrice: 210_000,
      shippingCost: 0,
      processingFee: 0,
      buyerTotal: 210_000,
      commissionZar: 16_500,
    });
    expect(h.gateway).toHaveBeenCalledTimes(1);
    expect(h.gateway.mock.calls[0][1]).toEqual(
      expect.objectContaining({ amountZarCents: 210_000 }),
    );

    const state = h.getState();
    expect(state.orders).toHaveLength(1);
    expect(state.orders[0]).toMatchObject({
      itemsSubtotal: 210_000,
      shippingSubtotal: 0,
      handlingSubtotal: 0,
      processingFee: 0,
      buyerTotal: 210_000,
    });
    expect(state.transactions).toHaveLength(2);

    const offerTx = state.transactions.find(
      (t: Row) => t.listingId === 'L-SHIRT',
    );
    const ordinaryTx = state.transactions.find(
      (t: Row) => t.listingId === 'L-CAMP',
    );
    expect(offerTx).toMatchObject({
      quantity: 2,
      listingPrice: 180_000,
      commissionZar: 14_400,
      processingFee: 0,
      buyerTotal: 180_000,
      sellerPayout: 165_600,
      orderId: state.orders[0].id,
    });
    expect(ordinaryTx).toMatchObject({
      quantity: 1,
      listingPrice: 30_000,
      commissionZar: 2_100,
      processingFee: 0,
      buyerTotal: 30_000,
      sellerPayout: 27_900,
      orderId: state.orders[0].id,
    });
    // Both children use the settled amounts. The seller's two Success Fees add
    // exactly to the seller-level fee (one fee, not one R10 floor per line).
    expect(offerTx!.commissionZar + ordinaryTx!.commissionZar).toBe(16_500);

    expect(state.orderLineItems).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          listingId: 'L-SHIRT',
          quantity: 2,
          unitPrice: 90_000,
          lineSubtotal: 180_000,
        }),
        expect.objectContaining({
          listingId: 'L-CAMP',
          quantity: 1,
          unitPrice: 30_000,
          lineSubtotal: 30_000,
        }),
      ]),
    );

    // The accepted offer is claimed once, by the guarded ACCEPTED→CONVERTED
    // update, and linked to the offer line's child transaction.
    expect(state.offers[0]).toMatchObject({
      status: 'CONVERTED',
      transactionId: offerTx!.id,
    });
    const claims = h.prisma.offer.updateMany.mock.calls.filter(
      ([args]: [Row]) => args.where?.id === 'O-SHIRT',
    );
    expect(claims).toHaveLength(1);
    expect(claims[0][0]).toEqual({
      where: {
        id: 'O-SHIRT',
        listingId: 'L-SHIRT',
        buyerId: BUYER,
        status: 'ACCEPTED',
        transactionId: null,
        expiresAt: { gt: expect.any(Date) },
      },
      data: { status: 'CONVERTED', transactionId: offerTx!.id },
    });
  });

  it('uses offerAmount × accepted quantity when no counter was made', async () => {
    const h = makeHarness({
      listings: [
        listing({
          id: 'L-SHIRT',
          status: 'PAYMENT_PENDING',
          price: 999_900,
          categorySlug: 'outdoor-clothing-footwear--jackets-and-shells',
          trackInventory: true,
          quantityAvailable: 0,
          quantityReserved: 2,
        }),
      ],
      offers: [
        offer({
          id: 'O-SHIRT',
          listingId: 'L-SHIRT',
          offerAmount: 80_000,
          counterAmount: null,
          quantity: 2,
        }),
      ],
    });

    await h.service.createOrderCheckout(
      BUYER,
      {
        buyerTermsAccepted: true,
        lines: [
          {
            listingId: 'L-SHIRT',
            offerId: 'O-SHIRT',
            shippingMethod: 'PRIVATE_ARRANGE',
            quantity: 77,
          },
        ],
      } as never,
      'https://x.test',
    );

    // 2 × R800 = R1,600; 8% clothing Success Fee = R128; seller gets
    // R1,472 and the buyer pays the R1,600 item total.
    const state = h.getState();
    expect(state.transactions).toHaveLength(1);
    expect(state.transactions[0]).toMatchObject({
      quantity: 2,
      listingPrice: 160_000,
      commissionZar: 12_800,
      processingFee: 0,
      buyerTotal: 160_000,
      sellerPayout: 147_200,
    });
    expect(state.orderLineItems[0]).toMatchObject({
      unitPrice: 80_000,
      quantity: 2,
      lineSubtotal: 160_000,
    });
    expect(h.gateway).toHaveBeenCalledWith(
      'OZOW',
      expect.objectContaining({ amountZarCents: 160_000 }),
    );
  });

  it('caps the order and gateway deadline at the EARLIEST accepted-offer expiry', async () => {
    const expiresSoon = inMinutes(8);
    const expiresLater = inMinutes(12);
    const h = makeHarness({
      listings: [
        listing({
          id: 'L-A',
          status: 'PAYMENT_PENDING',
          price: 900_000,
          categorySlug: 'camping-outdoor--tents',
        }),
        listing({
          id: 'L-B',
          status: 'PAYMENT_PENDING',
          price: 900_000,
          categorySlug: 'fishing--reels',
        }),
      ],
      offers: [
        offer({
          id: 'O-LATER',
          listingId: 'L-B',
          offerAmount: 70_000,
          expiresAt: expiresLater,
        }),
        offer({
          id: 'O-SOON',
          listingId: 'L-A',
          offerAmount: 60_000,
          expiresAt: expiresSoon,
        }),
      ],
    });
    const before = Date.now();
    await h.service.createOrderCheckout(
      BUYER,
      {
        buyerTermsAccepted: true,
        lines: [
          {
            listingId: 'L-B',
            offerId: 'O-LATER',
            shippingMethod: 'PRIVATE_ARRANGE',
          },
          {
            listingId: 'L-A',
            offerId: 'O-SOON',
            shippingMethod: 'PRIVATE_ARRANGE',
          },
        ],
      } as never,
      'https://x.test',
    );
    const after = Date.now();

    const order = h.getState().orders[0];
    expect(order.paymentAttemptExpiresAt.getTime()).toBe(
      expiresSoon.getTime(),
    );
    expect(order.paymentAttemptExpiresAt.getTime()).toBeLessThan(
      expiresLater.getTime(),
    );
    const gatewayExpiry = (h.gateway.mock.calls[0][1] as Row)
      .expirySeconds as number;
    const maxRemaining = Math.floor((expiresSoon.getTime() - before) / 1_000);
    const minRemaining = Math.floor((expiresSoon.getTime() - after) / 1_000);
    expect(gatewayExpiry).toBeLessThanOrEqual(maxRemaining);
    expect(gatewayExpiry).toBeGreaterThanOrEqual(minRemaining);
    expect(gatewayExpiry).toBeLessThan(15 * 60);
  });

  it('refuses a basket whose accepted offer has under two minutes left', async () => {
    const h = makeHarness({
      listings: [
        listing({
          id: 'L-CAMP',
          price: 30_000,
        }),
        listing({
          id: 'L-SHIRT',
          status: 'PAYMENT_PENDING',
          price: 900_000,
          categorySlug: 'outdoor-clothing-footwear--jackets-and-shells',
        }),
      ],
      offers: [
        offer({
          id: 'O-SHIRT',
          listingId: 'L-SHIRT',
          expiresAt: inMinutes(1.5),
        }),
      ],
    });

    await expect(
      h.service.createOrderCheckout(
        BUYER,
        { buyerTermsAccepted: true, lines: cartLines() } as never,
        'https://x.test',
      ),
    ).rejects.toThrow(/less than two minutes/i);

    const state = h.getState();
    expect(h.gateway).not.toHaveBeenCalled();
    expect(state.orders).toHaveLength(0);
    expect(state.orderLineItems).toHaveLength(0);
    expect(state.transactions).toHaveLength(0);
    expect(state.offers[0]).toMatchObject({
      status: 'ACCEPTED',
      transactionId: null,
    });
    // Neither the offered listing's pre-existing reservation nor its status is
    // touched by the unwind.
    expect(state.listings.find((l: Row) => l.id === 'L-SHIRT')).toMatchObject({
      status: 'PAYMENT_PENDING',
    });
    // The ordinary line's new reservation is the only one returned.
    expect(state.listings.find((l: Row) => l.id === 'L-CAMP')).toMatchObject({
      status: 'ACTIVE',
    });
  });

  it('rejects an auction offer before reserving or claiming anything', async () => {
    const h = makeHarness({
      listings: [
        listing({
          id: 'L-AUCTION',
          listingType: 'AUCTION',
          status: 'PAYMENT_PENDING',
          endedAt: new Date(),
          currentBid: 400_000,
          currentBidderId: BUYER,
        }),
      ],
      offers: [
        offer({ id: 'O-AUCTION', listingId: 'L-AUCTION', offerAmount: 400_000 }),
      ],
    });

    await expect(
      h.service.createOrderCheckout(
        BUYER,
        {
          buyerTermsAccepted: true,
          lines: [
            {
              listingId: 'L-AUCTION',
              offerId: 'O-AUCTION',
              shippingMethod: 'PRIVATE_ARRANGE',
            },
          ],
        } as never,
        'https://x.test',
      ),
    ).rejects.toThrow(/Auctions and swaps must be paid individually/i);

    const state = h.getState();
    expect(h.gateway).not.toHaveBeenCalled();
    expect(state.transactions).toHaveLength(0);
    expect(state.orders).toHaveLength(0);
    expect(state.offers[0]).toMatchObject({
      status: 'ACCEPTED',
      transactionId: null,
    });
  });
});

describe('accepted-offer claim and reservation safety', () => {
  it('rolls back earlier claims and unwinds ordinary lines when a later guarded claim loses', async () => {
    const h = makeHarness({
      listings: [
        listing({
          id: 'L-CAMP',
          price: 10_000,
        }),
        listing({
          id: 'L-O1',
          status: 'PAYMENT_PENDING',
          price: 900_000,
          categorySlug: 'outdoor-clothing-footwear--jackets-and-shells',
          trackInventory: true,
          quantityAvailable: 0,
          quantityReserved: 2,
        }),
        listing({
          id: 'L-O2',
          status: 'PAYMENT_PENDING',
          price: 900_000,
          categorySlug: 'optics--rifle-scopes',
          trackInventory: true,
          quantityAvailable: 0,
          quantityReserved: 1,
        }),
      ],
      offers: [
        offer({
          id: 'O-ONE',
          listingId: 'L-O1',
          offerAmount: 80_000,
          counterAmount: 90_000,
          quantity: 2,
        }),
        offer({
          id: 'O-TWO',
          listingId: 'L-O2',
          offerAmount: 50_000,
          counterAmount: null,
          quantity: 1,
        }),
      ],
      failClaimOfferId: 'O-TWO',
    });

    await expect(
      h.service.createOrderCheckout(
        BUYER,
        {
          buyerTermsAccepted: true,
          lines: [
            {
              listingId: 'L-CAMP',
              shippingMethod: 'PRIVATE_ARRANGE',
            },
            {
              listingId: 'L-O1',
              offerId: 'O-ONE',
              shippingMethod: 'PRIVATE_ARRANGE',
            },
            {
              listingId: 'L-O2',
              offerId: 'O-TWO',
              shippingMethod: 'PRIVATE_ARRANGE',
            },
          ],
        } as never,
        'https://x.test',
      ),
    ).rejects.toThrow(/no longer payable/i);

    const state = h.getState();
    expect(h.gateway).not.toHaveBeenCalled();
    // The whole interactive claim transaction rolled back: no order/children
    // and even the first offer (whose claim had succeeded) is ACCEPTED again.
    expect(state.orders).toHaveLength(0);
    expect(state.orderLineItems).toHaveLength(0);
    expect(state.transactions).toHaveLength(0);
    expect(state.offers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'O-ONE',
          status: 'ACCEPTED',
          transactionId: null,
        }),
        expect.objectContaining({
          id: 'O-TWO',
          status: 'ACCEPTED',
          transactionId: null,
        }),
      ]),
    );
    // Preexisting reservations survive; only the ordinary line is restocked.
    expect(state.listings.find((l: Row) => l.id === 'L-O1')).toMatchObject({
      status: 'PAYMENT_PENDING',
      quantityAvailable: 0,
      quantityReserved: 2,
    });
    expect(state.listings.find((l: Row) => l.id === 'L-O2')).toMatchObject({
      status: 'PAYMENT_PENDING',
      quantityAvailable: 0,
      quantityReserved: 1,
    });
    expect(state.listings.find((l: Row) => l.id === 'L-CAMP')).toMatchObject({
      status: 'ACTIVE',
    });
  });

  it('reverts the offer to ACCEPTED and keeps its reservation after gateway failure', async () => {
    const h = makeHarness({
      ...mixedListingsAndOffer(),
      gatewayFails: true,
    });

    await expect(
      h.service.createOrderCheckout(
        BUYER,
        { buyerTermsAccepted: true, lines: cartLines() } as never,
        'https://x.test',
      ),
    ).rejects.toThrow(/Payment processing failed/i);

    const state = h.getState();
    expect(h.gateway).toHaveBeenCalledTimes(1);
    // Gateway is minted only AFTER the offer was converted and linked.
    expect(state.offers[0]).toMatchObject({
      status: 'ACCEPTED',
      transactionId: null,
    });
    expect(state.orders).toHaveLength(0);
    expect(state.orderLineItems).toHaveLength(0);
    expect(state.transactions).toHaveLength(0);
    // The offer's own reservation predates the basket and must survive.
    expect(state.listings.find((l: Row) => l.id === 'L-SHIRT')).toMatchObject({
      status: 'PAYMENT_PENDING',
      quantityAvailable: 0,
      quantityReserved: 2,
    });
    // The ordinary line's fresh reservation is returned.
    expect(state.listings.find((l: Row) => l.id === 'L-CAMP')).toMatchObject({
      status: 'ACTIVE',
    });
  });

  it('locks an accepted-offer line from removeOrderLine', async () => {
    const prisma = {
      order: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'ORD1',
          buyerId: BUYER,
          paidAt: null,
          status: 'AWAITING_PAYMENT',
          lineItems: [
            {
              transactionId: 'TX1',
              listingId: 'L1',
              transaction: { id: 'TX1' },
              listing: { id: 'L1' },
            },
          ],
        }),
      },
      offer: {
        findFirst: jest.fn().mockResolvedValue({ id: 'O1' }),
        findMany: jest.fn(),
      },
    };
    const service = instantiate(prisma);

    await expect(
      service.removeOrderLine('ORD1', 'TX1', BUYER, 'https://x.test'),
    ).rejects.toThrow(/Accepted-offer items are locked/i);

    expect(prisma.offer.findFirst).toHaveBeenCalledWith({
      where: { transactionId: 'TX1', status: 'CONVERTED' },
      select: { id: true },
    });
    // Refused before any re-quote, write or fresh gateway session.
    expect(prisma.offer.findMany).not.toHaveBeenCalled();
  });

  it('cancels an unpaid offer basket as EXPIRED and releases its reservation once', async () => {
    const txc = {
      offer: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'O1', transactionId: 'TX1', status: 'CONVERTED' },
        ]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      listing: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'L1',
          status: 'PAYMENT_PENDING',
          trackInventory: true,
          quantityAvailable: 0,
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      transaction: {
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const prisma = {
      order: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'ORD1',
          buyerId: BUYER,
          paidAt: null,
          status: 'AWAITING_PAYMENT',
          transactions: [
            {
              id: 'TX1',
              paidAt: null,
              quantity: 2,
              listing: { id: 'L1', trackInventory: true },
            },
          ],
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      $transaction: jest.fn(async (fn: (tx: typeof txc) => unknown) =>
        fn(txc),
      ),
    };
    const service = instantiate(prisma);
    (service as any).syncOrderStatus = jest.fn().mockResolvedValue(null);

    await service.cancelUnpaidOrder('ORD1', BUYER);

    expect(prisma.order.updateMany).toHaveBeenCalledWith({
      where: { id: 'ORD1', paidAt: null, status: 'AWAITING_PAYMENT' },
      data: { status: 'CANCELLED', cancelledAt: expect.any(Date) },
    });
    expect(txc.offer.findMany).toHaveBeenCalledWith({
      where: { transactionId: { in: ['TX1'] } },
      select: { id: true, transactionId: true, status: true },
    });
    expect(txc.offer.updateMany).toHaveBeenCalledWith({
      where: { transactionId: { in: ['TX1'] }, status: 'CONVERTED' },
      data: { status: 'EXPIRED', transactionId: null },
    });
    expect(txc.offer.updateMany).toHaveBeenCalledTimes(1);
    expect(txc.listing.findUnique).toHaveBeenCalledTimes(1);
    expect(txc.listing.updateMany).toHaveBeenCalledTimes(1);
    expect(txc.listing.updateMany).toHaveBeenCalledWith({
      where: { id: 'L1', quantityReserved: { gte: 2 } },
      data: {
        quantityAvailable: { increment: 2 },
        quantityReserved: { decrement: 2 },
        status: 'ACTIVE',
      },
    });
    expect(txc.transaction.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['TX1'] } },
    });
  });

  it('quotes a combined courier parcel with the accepted quantity, not a tampered client quantity', async () => {
    const address = {
      streetAddress: '1 Main Road',
      suburb: 'Bellville',
      city: 'Cape Town',
      postalCode: '7530',
      province: 'WESTERN_CAPE',
      lat: -33.9,
      lng: 18.4,
    };
    const shipping = {
      quoteCombined: jest.fn().mockResolvedValue({
        priceCents: 8_500,
        serviceCode: 'bobgo_door',
        providerSlug: 'bobgo',
        serviceLevelCode: 'door',
        deliveryOption: 'DOOR_CHEAPEST',
      }),
      quoteForSelection: jest.fn(),
    };
    const h = makeHarness({ ...mixedListingsAndOffer(), shipping });

    await h.service.createOrderCheckout(
      BUYER,
      {
        buyerTermsAccepted: true,
        lines: [
          {
            listingId: 'L-CAMP',
            shippingMethod: 'COURIER',
            deliveryOption: 'DOOR_CHEAPEST',
            deliveryAddress: address,
            quantity: 1,
          },
          {
            listingId: 'L-SHIRT',
            offerId: 'O-SHIRT',
            shippingMethod: 'COURIER',
            deliveryOption: 'DOOR_CHEAPEST',
            deliveryAddress: address,
            // Maliciously cheaper parcel size. The accepted offer covers TWO
            // shirts, so the parcel quote must use two.
            quantity: 1,
          },
        ],
      } as never,
      'https://x.test',
    );

    expect(shipping.quoteCombined).toHaveBeenCalledTimes(1);
    expect(shipping.quoteCombined.mock.calls[0][0]).toEqual([
      { listingId: 'L-CAMP', quantity: 1 },
      { listingId: 'L-SHIRT', quantity: 2 },
    ]);
    expect(shipping.quoteForSelection).not.toHaveBeenCalled();
    const offerTx = h
      .getState()
      .transactions.find((t: Row) => t.listingId === 'L-SHIRT');
    expect(offerTx).toMatchObject({ quantity: 2, listingPrice: 180_000 });
  });
});
