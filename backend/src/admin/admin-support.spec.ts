// meilisearch is ESM and breaks ts-jest if imported for real
// (AdminService → ListingsService → SearchService pulls it in transitively).
jest.mock('meilisearch', () => ({ Meilisearch: class {} }));

import 'reflect-metadata';
import { GUARDS_METADATA, HEADERS_METADATA } from '@nestjs/common/constants';
import { AdminService } from './admin.service';
import {
  AdminListingsController,
  AdminOrdersController,
  AdminSearchController,
  AdminTransactionsController,
} from './admin.controller';
import { AdminJwtGuard } from './guards/admin-jwt.guard';
import {
  ADMIN_SEARCH_DEFAULT_LIMIT,
  ADMIN_SEARCH_MAX_LIMIT,
  normalizeAdminSearchLimit,
} from './admin-support.util';

/**
 * Admin Support reports are read-only, ADMIN-ONLY evidence surfaces.
 *
 * These specs pin the pieces most likely to regress silently:
 *  - support search reaches through seller/buyer/child transactions;
 *  - exact references rank first and `limit` is capped;
 *  - dossier queries have no leftover take:50 caps and batch their reads;
 *  - admin-only pre-moderation `originalContent` survives in the reports;
 *  - order line items carry seller + cover thumbnail + transaction link;
 *  - the search and dossier controllers remain AdminJwtGuard + no-store.
 */

function makeService(prisma: Record<string, unknown>) {
  return new AdminService(
    prisma as never,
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
    {} as never,
    {} as never,
    {} as never,
  );
}

type SearchKind = 'user' | 'listing' | 'transaction' | 'order';
type SearchArgs = {
  where?: Record<string, unknown>;
  take?: number;
  select?: any;
  orderBy?: any;
};

function makeSearchHarness() {
  const rows: Record<
    SearchKind,
    { exact: Record<string, unknown>[]; rest: Record<string, unknown>[] }
  > = {
    user: {
      exact: [
        {
          id: 'user_exact',
          username: 'exactuser',
          email: 'exact@example.com',
          sellerTier: 'NEW',
          isBanned: false,
          accountClosedAt: null,
          closure: null,
        },
      ],
      rest: [
        {
          id: 'user_rest_1',
          username: 'restuser',
          email: 'rest@example.com',
          sellerTier: 'NEW',
          isBanned: false,
          accountClosedAt: null,
          closure: null,
        },
        {
          id: 'user_rest_2',
          username: 'restuser2',
          email: 'rest2@example.com',
          sellerTier: 'NEW',
          isBanned: false,
          accountClosedAt: null,
          closure: null,
        },
      ],
    },
    listing: {
      exact: [
        {
          id: 'listing_exact',
          referenceNumber: 'UM000123',
          title: 'Exact Listing',
          status: 'ACTIVE',
          listingType: 'BUY_NOW',
          price: 12300,
          createdAt: new Date('2026-10-01T10:00:00Z'),
          seller: { id: 'seller_1', username: 'sellerone' },
          images: [
            {
              id: 'image_1',
              url: 'https://cdn.example/primary.jpg',
              isPrimary: true,
              order: 0,
            },
          ],
        },
      ],
      rest: [
        {
          id: 'listing_rest_1',
          referenceNumber: 'UM000124',
          title: 'Rest Listing',
          status: 'ACTIVE',
          listingType: 'BUY_NOW',
          price: 5000,
          createdAt: new Date('2026-10-02T10:00:00Z'),
          seller: { id: 'seller_2', username: 'sellertwo' },
          images: [],
        },
      ],
    },
    transaction: {
      exact: [
        {
          id: 'tx_exact',
          paymentStatus: 'HELD',
          buyerTotal: 15000,
          createdAt: new Date('2026-11-01T10:00:00Z'),
          listing: {
            id: 'listing_exact',
            title: 'Exact Listing',
            referenceNumber: 'UM000123',
          },
          buyer: { id: 'buyer_1', username: 'buyerone' },
          seller: { id: 'seller_1', username: 'sellerone' },
        },
      ],
      rest: [
        {
          id: 'tx_rest_1',
          paymentStatus: 'HELD',
          buyerTotal: 8000,
          createdAt: new Date('2026-11-02T10:00:00Z'),
          listing: {
            id: 'listing_rest',
            title: 'Rest Listing',
            referenceNumber: 'UM000124',
          },
          buyer: { id: 'buyer_2', username: 'buyertwo' },
          seller: { id: 'seller_2', username: 'sellertwo' },
        },
      ],
    },
    order: {
      exact: [
        {
          id: 'order_exact',
          orderReference: 'GG-ORD-0001',
          status: 'PAID',
          buyerTotal: 30000,
          paidAt: new Date('2026-11-03T10:00:00Z'),
          paymentMethod: 'MANUAL_EFT',
          createdAt: new Date('2026-11-03T09:00:00Z'),
          buyer: { id: 'buyer_1', username: 'buyerone' },
          _count: { transactions: 2, lineItems: 2 },
        },
      ],
      rest: [
        {
          id: 'order_rest_1',
          orderReference: 'GG-ORD-0002',
          status: 'AWAITING_PAYMENT',
          buyerTotal: 6000,
          paidAt: null,
          paymentMethod: 'MANUAL_EFT',
          createdAt: new Date('2026-11-04T09:00:00Z'),
          buyer: { id: 'buyer_2', username: 'buyertwo' },
          _count: { transactions: 1, lineItems: 1 },
        },
      ],
    },
  };

  const findManyFor = (kind: SearchKind) =>
    jest.fn(async (args: SearchArgs) => {
      // The full OR query is the one containing at least one `contains`
      // predicate; the exact query only uses id/equals/gateway comparisons.
      const source = JSON.stringify(args.where ?? {}).includes('"contains"')
        ? rows[kind].rest
        : rows[kind].exact;
      // Mimic Prisma applying `take`: the real rest query returns only its
      // top `limit` rows, which may overlap exact rows.
      return typeof args.take === 'number'
        ? source.slice(0, args.take)
        : source;
    });
  const prisma = {
    user: { findMany: findManyFor('user') },
    listing: { findMany: findManyFor('listing') },
    transaction: { findMany: findManyFor('transaction') },
    order: { findMany: findManyFor('order') },
  };

  return { prisma, rows };
}

function restWhere(mock: jest.Mock): Record<string, any> {
  const call = mock.mock.calls.find(([args]) =>
    JSON.stringify(args?.where ?? {}).includes('"contains"'),
  );
  if (!call) throw new Error('rest query was not called');
  return call[0].where;
}

function exactWhere(mock: jest.Mock): Record<string, any> {
  const call = mock.mock.calls.find(
    ([args]) => !JSON.stringify(args?.where ?? {}).includes('"contains"'),
  );
  if (!call) throw new Error('exact query was not called');
  return call[0].where;
}

const ic = (q: string) => ({ contains: q, mode: 'insensitive' });

describe('AdminService.globalSearch — Support lookup', () => {
  it('returns empty groups for a query shorter than two trimmed characters without touching Prisma', async () => {
    const { prisma } = makeSearchHarness();
    const service = makeService(prisma);

    await expect(service.globalSearch(' a ')).resolves.toEqual({
      users: [],
      listings: [],
      transactions: [],
      orders: [],
    });
    expect(prisma.user.findMany).not.toHaveBeenCalled();
    expect(prisma.listing.findMany).not.toHaveBeenCalled();
    expect(prisma.transaction.findMany).not.toHaveBeenCalled();
    expect(prisma.order.findMany).not.toHaveBeenCalled();
  });

  it('searches orders by reference, buyer contact/name and related transactions (tracking, listing, gateway)', async () => {
    const { prisma } = makeSearchHarness();
    const service = makeService(prisma);
    const q = 'GG-ORD-0001';
    const upper = q.toUpperCase();

    await service.globalSearch(q);

    const fullOr: any[] = restWhere(prisma.order.findMany).OR;
    expect(fullOr).toEqual(
      expect.arrayContaining([
        { id: q },
        { orderReference: ic(q) },
        { gatewayCheckoutId: q },
        { gatewayPaymentId: q },
        { gatewayMerchantRef: q },
        {
          buyer: {
            OR: expect.arrayContaining([
              { username: ic(q) },
              { email: ic(q) },
              { phone: ic(q) },
              { firstName: ic(q) },
              { lastName: ic(q) },
            ]),
          },
        },
      ]),
    );

    const childTx = fullOr.find((entry) => entry.transactions?.some);
    expect(childTx).toBeDefined();
    expect(childTx.transactions.some.OR).toEqual(
      expect.arrayContaining([
        { id: q },
        { trackingReference: ic(q) },
        { gatewayCheckoutId: q },
        { gatewayPaymentId: q },
        { gatewayMerchantRef: q },
        {
          listing: {
            OR: expect.arrayContaining([
              { title: ic(q) },
              { referenceNumber: { equals: upper } },
            ]),
          },
        },
      ]),
    );

    expect(exactWhere(prisma.order.findMany).OR).toEqual(
      expect.arrayContaining([
        { id: q },
        { orderReference: { equals: q, mode: 'insensitive' } },
        { gatewayCheckoutId: q },
        { gatewayPaymentId: q },
        { gatewayMerchantRef: q },
      ]),
    );
  });

  it('searches listings by existing fields AND seller contact/name fields', async () => {
    const { prisma } = makeSearchHarness();
    const service = makeService(prisma);
    const q = 'seller@example.com';

    await service.globalSearch(q);

    const fullOr: any[] = restWhere(prisma.listing.findMany).OR;
    expect(fullOr).toEqual(
      expect.arrayContaining([
        { title: ic(q) },
        { referenceNumber: { equals: q.toUpperCase() } },
        { make: ic(q) },
        { model: ic(q) },
        { id: q },
      ]),
    );
    const sellerFilter = fullOr.find((entry) => entry.seller?.OR);
    expect(sellerFilter).toBeDefined();
    expect(sellerFilter.seller.OR).toEqual(
      expect.arrayContaining([
        { username: ic(q) },
        { email: ic(q) },
        { phone: ic(q) },
        { firstName: ic(q) },
        { lastName: ic(q) },
      ]),
    );

    // Hard privacy boundary: listing rows select only username/id for the
    // seller and never seller email/phone, even though those fields are
    // searched server-side.
    const listingSelect = prisma.listing.findMany.mock.calls[0][0].select;
    expect(listingSelect.seller).toEqual({
      select: { id: true, username: true },
    });
    expect(JSON.stringify(listingSelect.seller)).not.toMatch(/email|phone/);
  });

  it('searches transactions by buyer name/contact, seller contact and listing title/reference', async () => {
    const { prisma } = makeSearchHarness();
    const service = makeService(prisma);
    const q = 'buyer@example.com';

    await service.globalSearch(q);

    const fullOr: any[] = restWhere(prisma.transaction.findMany).OR;
    expect(fullOr).toEqual(
      expect.arrayContaining([
        { id: q },
        { orderReference: ic(q) },
        { gatewayCheckoutId: q },
        { gatewayPaymentId: q },
        { gatewayMerchantRef: q },
        { gatewayPayoutId: q },
        { trackingReference: ic(q) },
        {
          buyer: {
            OR: expect.arrayContaining([
              { username: ic(q) },
              { email: ic(q) },
              { firstName: ic(q) },
              { lastName: ic(q) },
            ]),
          },
        },
        {
          seller: {
            OR: expect.arrayContaining([
              { username: ic(q) },
              { email: ic(q) },
            ]),
          },
        },
        {
          listing: {
            OR: expect.arrayContaining([
              { title: ic(q) },
              { referenceNumber: { equals: q.toUpperCase() } },
            ]),
          },
        },
      ]),
    );
    expect(exactWhere(prisma.transaction.findMany).OR).toEqual(
      expect.arrayContaining([
        { id: q },
        { gatewayCheckoutId: q },
        { gatewayPaymentId: q },
        { gatewayMerchantRef: q },
      ]),
    );
  });

  it('keeps closed-account names/contact in people search', async () => {
    const { prisma } = makeSearchHarness();
    const service = makeService(prisma);
    const q = 'old@example.com';

    await service.globalSearch(q);

    const fullOr: any[] = restWhere(prisma.user.findMany).OR;
    expect(fullOr).toEqual(
      expect.arrayContaining([
        { email: ic(q) },
        { username: ic(q) },
        { closure: { closedUsername: ic(q) } },
        { closure: { closedEmail: ic(q) } },
        { closure: { closedPhone: ic(q) } },
        { closure: { closedFirstName: ic(q) } },
        { closure: { closedLastName: ic(q) } },
      ]),
    );
  });

  it('returns exact matches first, attaches summary card fields, and strips raw listing images', async () => {
    const { prisma } = makeSearchHarness();
    const service = makeService(prisma);
    const out = await service.globalSearch('needle');

    expect(out.listings.map((l) => l.id)).toEqual([
      'listing_exact',
      'listing_rest_1',
    ]);
    expect(out.listings[0]).toMatchObject({
      id: 'listing_exact',
      referenceNumber: 'UM000123',
      title: 'Exact Listing',
      createdAt: expect.any(Date),
      seller: { id: 'seller_1', username: 'sellerone' },
      thumbnailUrl: 'https://cdn.example/primary.jpg',
      primaryImageUrl: 'https://cdn.example/primary.jpg',
    });
    expect(out.listings[0]).not.toHaveProperty('images');
    expect(out.listings[1].thumbnailUrl).toBeNull();
    expect(out.listings[1].primaryImageUrl).toBeNull();

    expect(out.transactions[0]).toMatchObject({
      id: 'tx_exact',
      listing: {
        id: 'listing_exact',
        title: 'Exact Listing',
        referenceNumber: 'UM000123',
      },
      buyer: { id: 'buyer_1', username: 'buyerone' },
      seller: { id: 'seller_1', username: 'sellerone' },
      paymentStatus: 'HELD',
      buyerTotal: 15000,
    });
    expect(out.transactions[0].createdAt).toBeInstanceOf(Date);
    expect(JSON.stringify(out.transactions)).not.toMatch(
      /email|phone|originalContent|content/,
    );

    expect(out.orders[0]).toMatchObject({
      id: 'order_exact',
      orderReference: 'GG-ORD-0001',
      buyer: { id: 'buyer_1', username: 'buyerone' },
      _count: { transactions: 2, lineItems: 2 },
    });
    expect(out.orders[0].paidAt).toBeInstanceOf(Date);

    // Deterministic order + one `take: limit` per exact/rest query.
    for (const mock of [
      prisma.user.findMany,
      prisma.listing.findMany,
      prisma.transaction.findMany,
      prisma.order.findMany,
    ]) {
      for (const [args] of mock.mock.calls) {
        expect(args.take).toBe(ADMIN_SEARCH_DEFAULT_LIMIT);
        expect(args.orderBy).toEqual([
          { createdAt: 'desc' },
          { id: 'asc' },
        ]);
      }
    }
  });

  it('caps limit at 50, clamps low values to 1, defaults invalid values, and slices merged output', async () => {
    expect(normalizeAdminSearchLimit(undefined)).toBe(
      ADMIN_SEARCH_DEFAULT_LIMIT,
    );
    expect(normalizeAdminSearchLimit(Number.NaN)).toBe(
      ADMIN_SEARCH_DEFAULT_LIMIT,
    );
    expect(normalizeAdminSearchLimit(0)).toBe(1);
    expect(normalizeAdminSearchLimit(-4)).toBe(1);
    expect(normalizeAdminSearchLimit(3.9)).toBe(3);
    expect(normalizeAdminSearchLimit(100)).toBe(ADMIN_SEARCH_MAX_LIMIT);

    const { prisma } = makeSearchHarness();
    const service = makeService(prisma);
    const out = await service.globalSearch('needle', 100);

    expect(out.orders).toHaveLength(2);
    for (const mock of [
      prisma.user.findMany,
      prisma.listing.findMany,
      prisma.transaction.findMany,
      prisma.order.findMany,
    ]) {
      for (const [args] of mock.mock.calls) {
        expect(args.take).toBe(50);
      }
    }

    const tiny = await service.globalSearch('needle', 1);
    expect(tiny.orders).toHaveLength(1);
    expect(tiny.orders[0].id).toBe('order_exact');
  });

  it('does not use a NOT-exact filter on the full OR queries (nullable exact fields would drop fuzzy matches)', async () => {
    const { prisma } = makeSearchHarness();
    const service = makeService(prisma);

    await service.globalSearch('buyer@example.com');

    for (const mock of [
      prisma.user.findMany,
      prisma.listing.findMany,
      prisma.transaction.findMany,
      prisma.order.findMany,
    ]) {
      expect(mock).toHaveBeenCalledTimes(2);
      const exact = exactWhere(mock);
      const rest = restWhere(mock);
      expect(Object.keys(exact)).toEqual(['OR']);
      expect(Object.keys(rest)).toEqual(['OR']);
      expect(rest).not.toHaveProperty('AND');
      expect(rest).not.toHaveProperty('NOT');
      expect(JSON.stringify(rest)).not.toContain('"NOT"');
    }
  });

  it('fills limit with distinct rows when exact rows overlap the full OR top-N', async () => {
    const h = makeSearchHarness();
    h.rows.user.rest = [
      h.rows.user.exact[0],
      h.rows.user.rest[0],
      { ...h.rows.user.rest[0], id: 'user_rest_2' },
    ];
    h.rows.listing.rest = [
      h.rows.listing.exact[0],
      h.rows.listing.rest[0],
      { ...h.rows.listing.rest[0], id: 'listing_rest_2' },
    ];
    h.rows.transaction.rest = [
      h.rows.transaction.exact[0],
      h.rows.transaction.rest[0],
      { ...h.rows.transaction.rest[0], id: 'tx_rest_2' },
    ];
    h.rows.order.rest = [
      h.rows.order.exact[0],
      h.rows.order.rest[0],
      { ...h.rows.order.rest[0], id: 'order_rest_2' },
    ];
    const service = makeService(h.prisma);

    const out = await service.globalSearch('needle', 2);

    expect(out.users.map((row) => row.id)).toEqual([
      'user_exact',
      'user_rest_1',
    ]);
    expect(out.listings.map((row) => row.id)).toEqual([
      'listing_exact',
      'listing_rest_1',
    ]);
    expect(out.transactions.map((row) => row.id)).toEqual([
      'tx_exact',
      'tx_rest_1',
    ]);
    expect(out.orders.map((row) => row.id)).toEqual([
      'order_exact',
      'order_rest_1',
    ]);
  });

  it('keeps an older exact row ahead of newer full-OR rows that fill the rest top-N', async () => {
    const h = makeSearchHarness();
    h.rows.order.rest = [
      { ...h.rows.order.rest[0], id: 'order_rest_newer' },
      { ...h.rows.order.rest[0], id: 'order_rest_newer_2' },
    ];
    const service = makeService(h.prisma);

    const out = await service.globalSearch('needle', 2);

    expect(out.orders.map((row) => row.id)).toEqual([
      'order_exact',
      'order_rest_newer',
    ]);
  });
});

function fiftyFive<T>(make: (index: number) => T): T[] {
  return Array.from({ length: 55 }, (_, index) => make(index));
}

function makeListingDossierHarness() {
  const listing = {
    id: 'listing_1',
    referenceNumber: 'UM000123',
    title: 'Listing for review',
    description: 'Full stored scalar fields come through the include.',
    status: 'ACTIVE',
    seller: {
      id: 'seller_1',
      username: 'sellerone',
      firstName: 'Seller',
      lastName: 'One',
      email: 'seller@example.com',
      phone: '0821112222',
      sellerTier: 'PRO',
      kycStatus: 'VERIFIED',
      trustScore: 90,
      isBanned: false,
      bannedAt: null,
      accountClosedAt: null,
      sellingBannedAt: null,
    },
    category: { id: 'cat_1', name: 'Rifles', isFirearm: true },
    images: [
      {
        id: 'image_primary',
        url: 'https://cdn.example/primary.jpg',
        publicId: 'public_primary',
        order: 1,
        isPrimary: true,
        createdAt: new Date('2026-10-01T10:00:00Z'),
      },
      {
        id: 'image_second',
        url: 'https://cdn.example/second.jpg',
        publicId: 'public_second',
        order: 2,
        isPrimary: false,
        createdAt: new Date('2026-10-01T10:01:00Z'),
      },
    ],
    video: {
      id: 'video_1',
      url: 'https://cdn.example/video.mp4',
      publicId: 'video_public',
      thumbnailUrl: 'https://cdn.example/poster.jpg',
      durationSeconds: 14,
      width: 1280,
      height: 720,
      audioEnabled: false,
      isHero: false,
      status: 'PENDING_REVIEW',
      moderationReasons: ['needs a human look'],
      reviewedAt: null,
      reviewedById: null,
      createdAt: new Date('2026-10-01T10:02:00Z'),
    },
    _count: {
      offers: 55,
      bids: 55,
      watchers: 55,
      wishlistedBy: 11,
      inquiries: 2,
      questions: 55,
      faqEntries: 1,
      transactions: 2,
    },
  };

  const offers = fiftyFive((i) => ({
    id: `offer_${i}`,
    offerAmount: 10000 + i,
    counterAmount: 12000,
    quantity: 2,
    buyerNote: 'buyer note',
    sellerNote: 'seller note',
    status: 'PENDING',
    attemptCount: 2,
    metAutoAccept: false,
    rejectReason: null,
    rejectNote: null,
    expiresAt: new Date('2026-12-01T10:00:00Z'),
    createdAt: new Date('2026-11-01T10:00:00Z'),
    buyer: { id: 'buyer_1', username: 'buyerone' },
  }));
  const bids = fiftyFive((i) => ({
    id: `bid_${i}`,
    amount: 15000 + i,
    maxAmount: 20000,
    isWinner: false,
    createdAt: new Date('2026-11-01T10:00:00Z'),
    bidder: { id: 'buyer_1', username: 'buyerone' },
  }));
  const watchers = fiftyFive((i) => ({
    id: `watch_${i}`,
    createdAt: new Date('2026-11-01T10:00:00Z'),
    user: { id: `watcher_${i}`, username: `watcher${i}` },
  }));
  const transactions = [
    {
      id: 'tx_1',
      orderId: 'order_1',
      orderReference: null,
      paymentStatus: 'HELD',
      buyerTotal: 25000,
      sellerPayout: 20000,
      createdAt: new Date('2026-11-02T10:00:00Z'),
      buyer: { id: 'buyer_1', username: 'buyerone' },
      seller: { id: 'seller_1', username: 'sellerone' },
      order: {
        id: 'order_1',
        orderReference: 'GG-ORD-0001',
        status: 'PAID',
      },
    },
    {
      id: 'tx_2',
      orderId: null,
      orderReference: 'GG-ORD-LEGACY',
      paymentStatus: 'RELEASED',
      buyerTotal: 12000,
      sellerPayout: 10000,
      createdAt: new Date('2026-10-20T10:00:00Z'),
      buyer: { id: 'buyer_2', username: 'buyertwo' },
      seller: { id: 'seller_1', username: 'sellerone' },
      order: null,
    },
  ].map((tx) => ({
    ...tx,
    paymentProvider: 'OZOW',
    feeModel: 'BUYNOW_MARKUP',
    quantity: 1,
    listingPrice: 12000,
    commissionZar: 0,
    processingFee: 500,
    shippingCost: 1000,
    shippingHandlingCents: 100,
    shippingStatus: 'NOT_SHIPPED',
    shippingMethod: 'COURIER',
    trackingReference: null,
    refundedAmount: 0,
    paidAt: new Date('2026-11-02T10:05:00Z'),
    acceptedAt: null,
    releasedAt: null,
    dispatchedAt: null,
    deliveredAt: null,
    cancelledByBuyerAt: null,
  }));
  const auditEvents = fiftyFive((i) => ({
    id: `audit_${i}`,
    action: 'LISTING_REVIEW',
    oldValue: null,
    newValue: null,
    reason: 'checked',
    createdAt: new Date('2026-11-01T10:00:00Z'),
    adminUser: { email: 'admin@example.com' },
  }));
  const questions = fiftyFive((i) => ({
    id: `question_${i}`,
    askerId: 'buyer_1',
    question: `Question ${i}?`,
    answer: i % 2 === 0 ? 'Answer' : null,
    answeredByUserId: i % 2 === 0 ? 'seller_1' : null,
    answeredAt: i % 2 === 0 ? new Date('2026-11-03T10:00:00Z') : null,
    autoAnsweredFromQuestionId: null,
    invalidatedAt: null,
    status: i % 2 === 0 ? 'ANSWERED' : 'PENDING_MODERATION',
    questionDecision: 'APPROVE',
    questionReason: null,
    reportedCount: 0,
    isPublic: true,
    createdAt: new Date('2026-11-01T10:00:00Z'),
    updatedAt: new Date('2026-11-03T10:00:00Z'),
    asker: { id: 'buyer_1', username: 'buyerone' },
    answeredByUser:
      i % 2 === 0 ? { id: 'seller_1', username: 'sellerone' } : null,
  }));

  const inquiries = [
    {
      id: 'inquiry_1',
      listingId: 'listing_1',
      buyerId: 'buyer_1',
      sellerId: 'seller_1',
      buyer: {
        id: 'buyer_1',
        username: 'buyerone',
        firstName: 'Buyer',
        lastName: 'One',
        email: 'buyer@example.com',
      },
      seller: {
        id: 'seller_1',
        username: 'sellerone',
        firstName: 'Seller',
        lastName: 'One',
        email: 'seller@example.com',
      },
      createdAt: new Date('2026-11-01T09:00:00Z'),
      updatedAt: new Date('2026-11-01T09:05:00Z'),
      lastMessageAt: new Date('2026-11-01T09:05:00Z'),
      sellerFirstReplyAt: new Date('2026-11-01T09:05:00Z'),
      faq: {
        id: 'faq_1',
        question: 'Does it come with a case?',
        answer: 'Yes, the original hard case is included.',
        hiddenAt: null,
        generatedAt: new Date('2026-11-01T09:06:00Z'),
        updatedAt: new Date('2026-11-01T09:06:00Z'),
      },
      messages: [
        {
          id: 'inquiry_msg_1',
          senderId: 'buyer_1',
          sender: { id: 'buyer_1', username: 'buyerone' },
          content: 'Does it come with a case?',
          originalContent: null,
          wasModerated: false,
          readAt: new Date('2026-11-01T09:02:00Z'),
          createdAt: new Date('2026-11-01T09:00:00Z'),
          media: [],
        },
        {
          id: 'inquiry_msg_2',
          senderId: 'seller_1',
          sender: { id: 'seller_1', username: 'sellerone' },
          content: 'Yes. [contact removed]',
          originalContent: 'Yes. Call me on 0829998888',
          wasModerated: true,
          readAt: null,
          createdAt: new Date('2026-11-01T09:05:00Z'),
          media: [
            {
              id: 'inquiry_media_1',
              kind: 'IMAGE',
              url: 'https://cdn.example/case.jpg',
              publicId: 'case_public',
              thumbnailUrl: 'https://cdn.example/case-thumb.jpg',
              durationSeconds: null,
              width: 800,
              height: 600,
              createdAt: new Date('2026-11-01T09:05:00Z'),
            },
          ],
        },
      ],
    },
    {
      id: 'inquiry_2',
      listingId: 'listing_1',
      buyerId: 'buyer_2',
      sellerId: 'seller_1',
      buyer: {
        id: 'buyer_2',
        username: 'buyertwo',
        firstName: 'Buyer',
        lastName: 'Two',
        email: 'buyer2@example.com',
      },
      seller: {
        id: 'seller_1',
        username: 'sellerone',
        firstName: 'Seller',
        lastName: 'One',
        email: 'seller@example.com',
      },
      createdAt: new Date('2026-10-30T09:00:00Z'),
      updatedAt: new Date('2026-10-30T09:00:00Z'),
      lastMessageAt: new Date('2026-10-30T09:00:00Z'),
      sellerFirstReplyAt: null,
      faq: null,
      messages: [
        {
          id: 'inquiry_msg_3',
          senderId: 'buyer_2',
          sender: { id: 'buyer_2', username: 'buyertwo' },
          content: 'Still available?',
          originalContent: null,
          wasModerated: false,
          readAt: null,
          createdAt: new Date('2026-10-30T09:00:00Z'),
          media: [],
        },
      ],
    },
  ];

  const complaints = fiftyFive((i) => ({
    id: `complaint_${i}`,
    referenceNumber: `CO000${i}`,
    category: 'DAMAGED',
    subject: 'Item arrived damaged',
    body: 'Evidence and description',
    status: 'OPEN',
    outcome: null,
    drovePayoutHold: true,
    role: 'BUYER',
    createdAt: new Date('2026-11-04T10:00:00Z'),
    updatedAt: new Date('2026-11-04T10:00:00Z'),
    resolvedAt: null,
    transactionId: 'tx_1',
    user: { id: 'buyer_1', username: 'buyerone' },
    photos: [
      {
        id: 'photo_1',
        url: 'https://cdn.example/evidence.mp4',
        mediaType: 'VIDEO',
        thumbnailUrl: 'https://cdn.example/evidence-thumb.jpg',
        durationSeconds: 6,
        order: 0,
        createdAt: new Date('2026-11-04T10:01:00Z'),
      },
    ],
  }));

  const messageRows = [
    {
      id: 'tx_msg_1',
      transactionId: 'tx_1',
      senderId: 'buyer_1',
      content: 'Where is my parcel?',
      originalContent: null,
      wasModerated: false,
      readAt: null,
      createdAt: new Date('2026-11-05T08:00:00Z'),
    },
    {
      id: 'tx_msg_2',
      transactionId: 'tx_1',
      senderId: 'seller_1',
      content: 'Tracking is GG[contact removed].',
      originalContent: 'Tracking is GG123 and call 0825556666.',
      wasModerated: true,
      readAt: new Date('2026-11-05T08:10:00Z'),
      createdAt: new Date('2026-11-05T08:05:00Z'),
    },
  ];

  const prisma = {
    listing: { findUnique: jest.fn().mockResolvedValue(listing) },
    offer: { findMany: jest.fn().mockResolvedValue(offers) },
    bid: { findMany: jest.fn().mockResolvedValue(bids) },
    auctionWatch: { findMany: jest.fn().mockResolvedValue(watchers) },
    transaction: { findMany: jest.fn().mockResolvedValue(transactions) },
    adminAuditEvent: { findMany: jest.fn().mockResolvedValue(auditEvents) },
    listingQuestion: { findMany: jest.fn().mockResolvedValue(questions) },
    listingInquiry: { findMany: jest.fn().mockResolvedValue(inquiries) },
    complaint: { findMany: jest.fn().mockResolvedValue(complaints) },
    message: { findMany: jest.fn().mockResolvedValue(messageRows) },
    user: { findMany: jest.fn().mockResolvedValue([]) },
  };

  return {
    prisma,
    listing,
    offers,
    bids,
    watchers,
    transactions,
    auditEvents,
    questions,
    inquiries,
    complaints,
    messageRows,
  };
}

describe('AdminService.getListingDossier — complete Support report', () => {
  it('returns every inquiry message/media, FAQ state and raw moderated originals', async () => {
    const h = makeListingDossierHarness();
    const service = makeService(h.prisma);
    const out = await service.getListingDossier('listing_1');

    expect(out.inquiries).toHaveLength(2);
    expect(out.inquiries[0]).toMatchObject({
      id: 'inquiry_1',
      listingId: 'listing_1',
      buyerId: 'buyer_1',
      sellerId: 'seller_1',
      buyer: {
        id: 'buyer_1',
        username: 'buyerone',
        firstName: 'Buyer',
        lastName: 'One',
        email: 'buyer@example.com',
      },
      seller: {
        id: 'seller_1',
        username: 'sellerone',
        firstName: 'Seller',
        lastName: 'One',
        email: 'seller@example.com',
      },
      faq: {
        id: 'faq_1',
        question: 'Does it come with a case?',
        answer: 'Yes, the original hard case is included.',
        hiddenAt: null,
      },
    });
    expect(out.inquiries[1].faq).toBeNull();
    expect(out.inquiries[0].messages).toHaveLength(2);
    expect(out.inquiries[0].messages[1]).toMatchObject({
      id: 'inquiry_msg_2',
      senderId: 'seller_1',
      sender: { id: 'seller_1', username: 'sellerone' },
      content: 'Yes. [contact removed]',
      originalContent: 'Yes. Call me on 0829998888',
      wasModerated: true,
    });
    expect(out.inquiries[0].messages[1].media).toEqual([
      expect.objectContaining({
        id: 'inquiry_media_1',
        kind: 'IMAGE',
        url: 'https://cdn.example/case.jpg',
        publicId: 'case_public',
        thumbnailUrl: 'https://cdn.example/case-thumb.jpg',
        durationSeconds: null,
        width: 800,
        height: 600,
      }),
    ]);

    const args = h.prisma.listingInquiry.findMany.mock.calls[0][0];
    expect(args.take).toBeUndefined();
    expect(args.orderBy).toEqual([
      { lastMessageAt: 'desc' },
      { id: 'asc' },
    ]);
    expect(args.select.messages.orderBy).toEqual([
      { createdAt: 'asc' },
      { id: 'asc' },
    ]);
    expect(args.select.messages.take).toBeUndefined();
    expect(args.select.messages.select).toMatchObject({
      senderId: true,
      sender: { select: { id: true, username: true } },
      content: true,
      originalContent: true,
      wasModerated: true,
      readAt: true,
      createdAt: true,
      media: expect.objectContaining({
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: expect.objectContaining({
          id: true,
          kind: true,
          url: true,
          publicId: true,
          thumbnailUrl: true,
          durationSeconds: true,
          width: true,
          height: true,
          createdAt: true,
        }),
      }),
    });
    expect(args.select.faq.select).toEqual({
      id: true,
      question: true,
      answer: true,
      hiddenAt: true,
      generatedAt: true,
      updatedAt: true,
    });
  });

  it('includes all legacy questions with answer timestamps, all offers/bids/watchers, and no take caps', async () => {
    const h = makeListingDossierHarness();
    const service = makeService(h.prisma);
    const out = await service.getListingDossier('listing_1');

    expect(out.questions).toHaveLength(55);
    expect(out.questions[0]).toMatchObject({
      id: 'question_0',
      question: 'Question 0?',
      answer: 'Answer',
      answeredAt: expect.any(Date),
      status: 'ANSWERED',
      asker: { id: 'buyer_1', username: 'buyerone' },
      answeredByUser: { id: 'seller_1', username: 'sellerone' },
    });
    expect(out.offers).toHaveLength(55);
    expect(out.offers[0]).toMatchObject({
      quantity: 2,
      attemptCount: 2,
      metAutoAccept: false,
      rejectReason: null,
      rejectNote: null,
      expiresAt: expect.any(Date),
      offerAmount: 10000,
      counterAmount: 12000,
      buyerNote: 'buyer note',
      sellerNote: 'seller note',
      status: 'PENDING',
      buyer: { id: 'buyer_1', username: 'buyerone' },
    });
    expect(out.bids).toHaveLength(55);
    expect(out.watchers).toHaveLength(55);
    expect(out.auditEvents).toHaveLength(55);
    expect(out.complaints).toHaveLength(55);

    for (const mock of [
      h.prisma.offer.findMany,
      h.prisma.bid.findMany,
      h.prisma.auctionWatch.findMany,
      h.prisma.transaction.findMany,
      h.prisma.adminAuditEvent.findMany,
      h.prisma.listingQuestion.findMany,
      h.prisma.listingInquiry.findMany,
      h.prisma.complaint.findMany,
      h.prisma.message.findMany,
    ]) {
      for (const [args] of mock.mock.calls) {
        expect(args.take).toBeUndefined();
      }
    }

    const questionArgs = h.prisma.listingQuestion.findMany.mock.calls[0][0];
    expect(questionArgs.orderBy).toEqual([
      { createdAt: 'desc' },
      { id: 'asc' },
    ]);
    expect(questionArgs.select).toMatchObject({
      answer: true,
      answeredByUserId: true,
      answeredAt: true,
      answeredByUser: { select: { id: true, username: true } },
      status: true,
      asker: { select: { id: true, username: true } },
    });
    const offerArgs = h.prisma.offer.findMany.mock.calls[0][0];
    expect(offerArgs.select).toMatchObject({
      quantity: true,
      expiresAt: true,
      attemptCount: true,
      metAutoAccept: true,
      rejectReason: true,
      rejectNote: true,
      counterAmount: true,
      offerAmount: true,
      buyerNote: true,
      sellerNote: true,
      status: true,
      createdAt: true,
      buyer: { select: { id: true, username: true } },
    });
  });

  it('builds transactionThreads for all transactions, grouped and ascending, with moderated originalContent', async () => {
    const h = makeListingDossierHarness();
    const service = makeService(h.prisma);
    const out = await service.getListingDossier('listing_1');

    expect(out.transactionThreads).toHaveLength(2);
    expect(out.transactionThreads[0]).toMatchObject({
      transactionId: 'tx_1',
      orderId: 'order_1',
      orderReference: 'GG-ORD-0001',
      buyer: { id: 'buyer_1', username: 'buyerone' },
      seller: { id: 'seller_1', username: 'sellerone' },
    });
    expect(out.transactionThreads[0].messages).toEqual([
      expect.objectContaining({
        id: 'tx_msg_1',
        senderId: 'buyer_1',
        sender: { id: 'buyer_1', username: 'buyerone' },
        content: 'Where is my parcel?',
        originalContent: null,
        wasModerated: false,
      }),
      expect.objectContaining({
        id: 'tx_msg_2',
        senderId: 'seller_1',
        sender: { id: 'seller_1', username: 'sellerone' },
        content: 'Tracking is GG[contact removed].',
        originalContent: 'Tracking is GG123 and call 0825556666.',
        wasModerated: true,
      }),
    ]);
    // The second transaction has no messages but still gets an empty thread
    // so the Support page can render its "no messages" state.
    expect(out.transactionThreads[1]).toMatchObject({
      transactionId: 'tx_2',
      orderId: null,
      orderReference: 'GG-ORD-LEGACY',
      messages: [],
    });

    const messageArgs = h.prisma.message.findMany.mock.calls[0][0];
    expect(messageArgs.where).toEqual({
      transaction: { listingId: 'listing_1' },
    });
    expect(messageArgs.take).toBeUndefined();
    expect(messageArgs.orderBy).toEqual([
      { transactionId: 'asc' },
      { createdAt: 'asc' },
      { id: 'asc' },
    ]);
    expect(messageArgs.select).toMatchObject({
      senderId: true,
      content: true,
      originalContent: true,
      wasModerated: true,
      readAt: true,
      createdAt: true,
    });
    // One batched message query, not one per transaction.
    expect(h.prisma.message.findMany).toHaveBeenCalledTimes(1);
  });

  it('returns all complaints/evidence linked through the listing transactions and wishlist count', async () => {
    const h = makeListingDossierHarness();
    const service = makeService(h.prisma);
    const out = await service.getListingDossier('listing_1');

    expect(out.wishlistCount).toBe(11);
    expect(out.listing._count.wishlistedBy).toBe(11);
    expect(out.listing._count.offers).toBe(55);
    expect(out.listing._count.bids).toBe(55);
    expect(out.listing._count.watchers).toBe(55);

    expect(out.complaints[0]).toMatchObject({
      referenceNumber: 'CO0000',
      category: 'DAMAGED',
      subject: 'Item arrived damaged',
      body: 'Evidence and description',
      status: 'OPEN',
      outcome: null,
      resolvedAt: null,
      user: { id: 'buyer_1', username: 'buyerone' },
      transactionId: 'tx_1',
      photos: [
        expect.objectContaining({
          id: 'photo_1',
          url: 'https://cdn.example/evidence.mp4',
          mediaType: 'VIDEO',
          thumbnailUrl: 'https://cdn.example/evidence-thumb.jpg',
          durationSeconds: 6,
        }),
      ],
    });
    const complaintArgs = h.prisma.complaint.findMany.mock.calls[0][0];
    expect(complaintArgs.where).toEqual({
      transaction: { listingId: 'listing_1' },
    });
    expect(complaintArgs.take).toBeUndefined();
    expect(complaintArgs.select).toMatchObject({
      referenceNumber: true,
      category: true,
      subject: true,
      body: true,
      status: true,
      outcome: true,
      createdAt: true,
      resolvedAt: true,
      transactionId: true,
      user: { select: { id: true, username: true } },
      photos: expect.objectContaining({
        select: expect.objectContaining({
          id: true,
          url: true,
          mediaType: true,
          thumbnailUrl: true,
          durationSeconds: true,
        }),
      }),
    });
  });

  it('selects full listing scalars + ordered images, video moderation, seller status and transaction order links', async () => {
    const h = makeListingDossierHarness();
    const service = makeService(h.prisma);
    const out = await service.getListingDossier('listing_1');

    expect(out.listing).toMatchObject({
      id: 'listing_1',
      description: 'Full stored scalar fields come through the include.',
      seller: {
        id: 'seller_1',
        username: 'sellerone',
        firstName: 'Seller',
        lastName: 'One',
        email: 'seller@example.com',
        phone: '0821112222',
        sellerTier: 'PRO',
        kycStatus: 'VERIFIED',
        trustScore: 90,
        isBanned: false,
        accountClosedAt: null,
      },
      video: {
        thumbnailUrl: 'https://cdn.example/poster.jpg',
        url: 'https://cdn.example/video.mp4',
        status: 'PENDING_REVIEW',
        moderationReasons: ['needs a human look'],
        reviewedAt: null,
      },
      category: { id: 'cat_1', name: 'Rifles', isFirearm: true },
    });
    expect(out.transactions[0]).toMatchObject({
      id: 'tx_1',
      orderId: 'order_1',
      order: {
        id: 'order_1',
        orderReference: 'GG-ORD-0001',
        status: 'PAID',
      },
      buyer: { id: 'buyer_1', username: 'buyerone' },
      seller: { id: 'seller_1', username: 'sellerone' },
      paymentStatus: 'HELD',
      buyerTotal: 25000,
      sellerPayout: 20000,
    });
    expect(out.transactions[0]).toMatchObject({
      paymentStatus: 'HELD',
      shippingStatus: 'NOT_SHIPPED',
      buyerTotal: 25000,
      sellerPayout: 20000,
      paidAt: expect.any(Date),
      createdAt: expect.any(Date),
    });

    const listingArgs = h.prisma.listing.findUnique.mock.calls[0][0];
    expect(listingArgs.include.images.orderBy).toEqual([
      { isPrimary: 'desc' },
      { order: 'asc' },
      { createdAt: 'asc' },
      { id: 'asc' },
    ]);
    expect(listingArgs.include.images.take).toBeUndefined();
    expect(listingArgs.include.video.select).toMatchObject({
      thumbnailUrl: true,
      url: true,
      status: true,
      moderationReasons: true,
      reviewedAt: true,
    });
    expect(listingArgs.include.seller.select).toMatchObject({
      firstName: true,
      lastName: true,
      phone: true,
      sellerTier: true,
      kycStatus: true,
      trustScore: true,
      isBanned: true,
      accountClosedAt: true,
      closure: expect.objectContaining({
        select: expect.objectContaining({
          closedUsername: true,
          closedEmail: true,
          closedPhone: true,
        }),
      }),
    });
    expect(listingArgs.include._count.select).toMatchObject({
      offers: true,
      bids: true,
      watchers: true,
      wishlistedBy: true,
    });
    expect(JSON.stringify(listingArgs)).not.toContain('bankAccountNumber');

    const txArgs = h.prisma.transaction.findMany.mock.calls[0][0];
    expect(txArgs.orderBy).toEqual([{ createdAt: 'desc' }, { id: 'asc' }]);
    expect(txArgs.select).toMatchObject({
      id: true,
      orderId: true,
      orderReference: true,
      paymentStatus: true,
      shippingStatus: true,
      buyerTotal: true,
      sellerPayout: true,
      createdAt: true,
      paidAt: true,
      releasedAt: true,
      dispatchedAt: true,
      deliveredAt: true,
      buyer: { select: { id: true, username: true } },
      seller: { select: { id: true, username: true } },
      order: expect.objectContaining({
        select: expect.objectContaining({
          id: true,
          orderReference: true,
          status: true,
        }),
      }),
    });
    expect(JSON.stringify(txArgs)).not.toContain('bankAccountNumber');
  });
});

function makeOrderDossierHarness() {
  const createdAt = new Date('2026-11-10T09:00:00Z');
  const order = {
    id: 'order_1',
    orderReference: 'GG-ORD-0001',
    status: 'PAID',
    paymentMethod: 'MANUAL_EFT',
    paymentProvider: 'OZOW',
    gatewayCheckoutId: 'checkout_1',
    gatewayPaymentId: 'payment_1',
    gatewayMerchantRef: 'merchant_1',
    gatewayResultCode: '0',
    paymentAttemptExpiresAt: new Date('2026-11-10T09:15:00Z'),
    cancelledAt: null,
    itemsSubtotal: 3000,
    shippingSubtotal: 1000,
    handlingSubtotal: 100,
    processingFee: 200,
    buyerTotal: 4300,
    manualPayByAt: new Date('2026-11-10T10:00:00Z'),
    manualDetectedAt: new Date('2026-11-10T09:20:00Z'),
    manualCancelledAt: null,
    manualWarn12hAt: null,
    manualWarn1hAt: null,
    paidAt: new Date('2026-11-10T09:25:00Z'),
    createdAt,
    updatedAt: createdAt,
    buyer: {
      id: 'buyer_1',
      username: 'buyerone',
      email: 'buyer@example.com',
      phone: '0821234567',
    },
    lineItems: [
      {
        id: 'line_1',
        orderId: 'order_1',
        listingId: 'listing_1',
        sellerId: 'seller_1',
        transactionId: 'tx_1',
        quantity: 2,
        unitPrice: 1000,
        lineSubtotal: 2000,
        createdAt,
        listing: {
          id: 'listing_1',
          title: 'First listing',
          referenceNumber: 'UM000001',
          images: [
            {
              id: 'image_1',
              url: 'https://cdn.example/primary.jpg',
              isPrimary: true,
              order: 0,
            },
          ],
        },
        transaction: { id: 'tx_1', paymentStatus: 'HELD' },
      },
      {
        id: 'line_2',
        orderId: 'order_1',
        listingId: 'listing_2',
        sellerId: 'seller_2',
        transactionId: 'tx_2',
        quantity: 1,
        unitPrice: 1000,
        lineSubtotal: 1000,
        createdAt,
        listing: {
          id: 'listing_2',
          title: 'Second listing',
          referenceNumber: 'UM000002',
          images: [],
        },
        transaction: { id: 'tx_2', paymentStatus: 'HELD' },
      },
    ],
    transactions: [
      {
        id: 'tx_1',
        orderId: 'order_1',
        paymentStatus: 'HELD',
        paymentProvider: 'OZOW',
        feeModel: 'BUYNOW_MARKUP',
        quantity: 2,
        listingPrice: 2000,
        commissionZar: 0,
        processingFee: 100,
        shippingCost: 500,
        shippingHandlingCents: 50,
        shippingMethod: 'COURIER',
        shippingStatus: 'NOT_SHIPPED',
        shipsWithId: 'tx_2',
        trackingReference: null,
        buyerTotal: 2650,
        sellerPayout: 2000,
        refundedAmount: 0,
        gatewayCheckoutId: 'checkout_1',
        gatewayPaymentId: 'payment_1',
        gatewayMerchantRef: 'merchant_1',
        createdAt,
        paidAt: new Date('2026-11-10T09:25:00Z'),
        acceptedAt: null,
        releasedAt: null,
        dispatchedAt: null,
        deliveredAt: null,
        listing: { id: 'listing_1', title: 'First listing', referenceNumber: 'UM000001' },
        seller: { id: 'seller_1', username: 'sellerone' },
      },
    ],
  };
  const sellers = [
    { id: 'seller_1', username: 'sellerone' },
    { id: 'seller_2', username: 'sellertwo' },
  ];
  const prisma = {
    order: { findUnique: jest.fn().mockResolvedValue(order) },
    user: { findMany: jest.fn().mockResolvedValue(sellers) },
  };
  return { prisma, order, sellers };
}

describe('AdminService.getOrderDossier — complete Support report', () => {
  it('returns line items with seller, listing thumbnail and transaction link, plus gateway/timing fields', async () => {
    const h = makeOrderDossierHarness();
    const service = makeService(h.prisma);
    const out = await service.getOrderDossier('order_1');

    expect(out.order).toMatchObject({
      id: 'order_1',
      orderReference: 'GG-ORD-0001',
      status: 'PAID',
      paymentMethod: 'MANUAL_EFT',
      paymentProvider: 'OZOW',
      gatewayCheckoutId: 'checkout_1',
      gatewayPaymentId: 'payment_1',
      gatewayMerchantRef: 'merchant_1',
      gatewayResultCode: '0',
      paymentAttemptExpiresAt: expect.any(Date),
      manualPayByAt: expect.any(Date),
      manualDetectedAt: expect.any(Date),
      createdAt: expect.any(Date),
      updatedAt: expect.any(Date),
      buyer: {
        id: 'buyer_1',
        username: 'buyerone',
        email: 'buyer@example.com',
        phone: '0821234567',
      },
      itemsSubtotal: 3000,
      shippingSubtotal: 1000,
      handlingSubtotal: 100,
      processingFee: 200,
      buyerTotal: 4300,
    });

    expect(out.order.lineItems).toHaveLength(2);
    expect(out.order.lineItems[0]).toMatchObject({
      id: 'line_1',
      quantity: 2,
      unitPrice: 1000,
      lineSubtotal: 2000,
      listingId: 'listing_1',
      sellerId: 'seller_1',
      transactionId: 'tx_1',
      listing: {
        id: 'listing_1',
        title: 'First listing',
        referenceNumber: 'UM000001',
        thumbnailUrl: 'https://cdn.example/primary.jpg',
        images: [
          {
            id: 'image_1',
            url: 'https://cdn.example/primary.jpg',
            isPrimary: true,
          },
        ],
      },
      seller: { id: 'seller_1', username: 'sellerone' },
      transaction: { id: 'tx_1', paymentStatus: 'HELD' },
    });
    expect(out.order.lineItems[1]).toMatchObject({
      id: 'line_2',
      listing: {
        id: 'listing_2',
        title: 'Second listing',
        referenceNumber: 'UM000002',
        thumbnailUrl: null,
        images: [],
      },
      seller: { id: 'seller_2', username: 'sellertwo' },
      transactionId: 'tx_2',
    });

    // Existing transaction shape is preserved, with orderId and richer
    // commerce timing added.
    expect(out.order.transactions[0]).toMatchObject({
      id: 'tx_1',
      orderId: 'order_1',
      paymentStatus: 'HELD',
      shippingMethod: 'COURIER',
      shippingStatus: 'NOT_SHIPPED',
      shipsWithId: 'tx_2',
      buyerTotal: 2650,
      sellerPayout: 2000,
      refundedAmount: 0,
      listing: {
        id: 'listing_1',
        title: 'First listing',
        referenceNumber: 'UM000001',
      },
      seller: { id: 'seller_1', username: 'sellerone' },
    });
    expect(out.order.transactions[0]).toMatchObject({
      orderId: 'order_1',
      gatewayCheckoutId: 'checkout_1',
      gatewayPaymentId: 'payment_1',
      gatewayMerchantRef: 'merchant_1',
    });

    // Sellers are resolved in one batch: OrderLineItem has no seller relation.
    expect(h.prisma.user.findMany).toHaveBeenCalledTimes(1);
    expect(h.prisma.user.findMany).toHaveBeenCalledWith({
      where: { id: { in: ['seller_1', 'seller_2'] } },
      select: { id: true, username: true },
    });
  });

  it('selects lineItems and gateway/timing columns and chooses a single primary-first cover without sensitive fields', async () => {
    const h = makeOrderDossierHarness();
    const service = makeService(h.prisma);
    await service.getOrderDossier('order_1');

    const select = h.prisma.order.findUnique.mock.calls[0][0].select;
    expect(select).toMatchObject({
      id: true,
      orderReference: true,
      status: true,
      paymentMethod: true,
      paymentProvider: true,
      gatewayCheckoutId: true,
      gatewayPaymentId: true,
      gatewayMerchantRef: true,
      gatewayResultCode: true,
      paymentAttemptExpiresAt: true,
      manualPayByAt: true,
      manualDetectedAt: true,
      manualCancelledAt: true,
      manualWarn12hAt: true,
      manualWarn1hAt: true,
      paidAt: true,
      createdAt: true,
      updatedAt: true,
    });
    expect(select.lineItems.select).toMatchObject({
      quantity: true,
      unitPrice: true,
      lineSubtotal: true,
      listingId: true,
      sellerId: true,
      transactionId: true,
      listing: expect.objectContaining({
        select: expect.objectContaining({
          id: true,
          title: true,
          referenceNumber: true,
          images: expect.objectContaining({
            orderBy: [
              { isPrimary: 'desc' },
              { order: 'asc' },
              { createdAt: 'asc' },
              { id: 'asc' },
            ],
            take: 1,
            select: { id: true, url: true, isPrimary: true, order: true },
          }),
        }),
      }),
      transaction: { select: { id: true, paymentStatus: true } },
    });
    expect(select.transactions.select).toMatchObject({
      id: true,
      orderId: true,
      paymentStatus: true,
      shippingMethod: true,
      shippingStatus: true,
      shipsWithId: true,
      buyerTotal: true,
      sellerPayout: true,
      refundedAmount: true,
      listing: { select: { id: true, title: true, referenceNumber: true } },
      seller: { select: { id: true, username: true } },
    });
    expect(JSON.stringify(select)).not.toMatch(/bankAccount|passwordHash|idNumber/);
  });
});

function makeTransactionDossierHarness() {
  const tx = {
    id: 'tx_1',
    orderId: 'order_1',
    paymentStatus: 'HELD',
    buyerTotal: 25000,
    sellerPayout: 20000,
    listing: {
      id: 'listing_1',
      referenceNumber: 'UM000123',
      title: 'Listing for review',
      price: 20000,
      listingType: 'BUY_NOW',
      isFirearm: false,
      images: [{ url: 'https://cdn.example/primary.jpg' }],
    },
    buyer: {
      id: 'buyer_1',
      username: 'buyerone',
      email: 'buyer@example.com',
      phone: '0821234567',
      kycStatus: 'VERIFIED',
      sellerTier: 'NEW',
    },
    seller: {
      id: 'seller_1',
      username: 'sellerone',
      email: 'seller@example.com',
      phone: '0827654321',
      kycStatus: 'VERIFIED',
      sellerTier: 'PRO',
      profileCompletedAt: new Date('2026-10-01T10:00:00Z'),
      bankVerifiedAt: new Date('2026-10-01T10:00:00Z'),
    },
    order: {
      id: 'order_1',
      orderReference: 'GG-ORD-0001',
      status: 'PAID',
      paidAt: new Date('2026-11-01T10:00:00Z'),
      buyerTotal: 25000,
      createdAt: new Date('2026-11-01T09:00:00Z'),
      _count: { lineItems: 1 },
      transactions: [
        {
          id: 'tx_1',
          paymentStatus: 'HELD',
          shippingMethod: 'COURIER',
          shippingStatus: 'NOT_SHIPPED',
          shipsWithId: null,
          buyerTotal: 25000,
          listing: { title: 'Listing for review', referenceNumber: 'UM000123' },
          seller: { id: 'seller_1', username: 'sellerone' },
        },
      ],
    },
    rating: null,
    trackingEvents: [],
  };
  const messageRows = [
    {
      id: 'message_1',
      senderId: 'buyer_1',
      content: 'Hello [contact removed]',
      originalContent: 'Hello 0821234567',
      wasModerated: true,
      readAt: null,
      createdAt: new Date('2026-11-02T09:00:00Z'),
    },
    {
      id: 'message_2',
      senderId: 'seller_1',
      content: 'Thanks, I will pack it today.',
      originalContent: null,
      wasModerated: false,
      readAt: new Date('2026-11-02T09:10:00Z'),
      createdAt: new Date('2026-11-02T09:05:00Z'),
    },
  ];
  const auditEvents = [
    {
      id: 'audit_1',
      action: 'TRANSACTION_RELEASE',
      oldValue: null,
      newValue: null,
      reason: 'checked',
      createdAt: new Date('2026-11-03T09:00:00Z'),
      adminUser: { email: 'admin@example.com' },
    },
  ];
  const complaints = [
    {
      id: 'complaint_1',
      referenceNumber: 'CO0001',
      category: 'NOT_ARRIVED',
      subject: 'Parcel not arrived',
      body: 'Case body',
      status: 'OPEN',
      outcome: null,
      drovePayoutHold: true,
      createdAt: new Date('2026-11-04T09:00:00Z'),
      resolvedAt: null,
      user: { id: 'buyer_1', username: 'buyerone' },
      photos: [],
    },
  ];
  const prisma = {
    transaction: { findUnique: jest.fn().mockResolvedValue(tx) },
    adminAuditEvent: { findMany: jest.fn().mockResolvedValue(auditEvents) },
    complaint: { findMany: jest.fn().mockResolvedValue(complaints) },
    message: { findMany: jest.fn().mockResolvedValue(messageRows) },
    user: { findMany: jest.fn().mockResolvedValue([]) },
  };
  return { prisma, tx, messageRows, auditEvents, complaints };
}

describe('AdminService.getTransactionDossier — message thread', () => {
  it('returns every transaction message ascending, with sender usernames and raw moderated originalContent', async () => {
    const h = makeTransactionDossierHarness();
    const service = makeService(h.prisma);
    const out = await service.getTransactionDossier('tx_1');

    expect(out.transaction).toMatchObject({
      id: 'tx_1',
      order: { id: 'order_1', orderReference: 'GG-ORD-0001' },
    });
    expect(out.auditEvents).toEqual(h.auditEvents);
    expect(out.complaints).toEqual(h.complaints);
    expect(out.messages).toEqual([
      {
        id: 'message_1',
        senderId: 'buyer_1',
        sender: { id: 'buyer_1', username: 'buyerone' },
        content: 'Hello [contact removed]',
        originalContent: 'Hello 0821234567',
        wasModerated: true,
        readAt: null,
        createdAt: new Date('2026-11-02T09:00:00Z'),
      },
      {
        id: 'message_2',
        senderId: 'seller_1',
        sender: { id: 'seller_1', username: 'sellerone' },
        content: 'Thanks, I will pack it today.',
        originalContent: null,
        wasModerated: false,
        readAt: new Date('2026-11-02T09:10:00Z'),
        createdAt: new Date('2026-11-02T09:05:00Z'),
      },
    ]);

    const messageArgs = h.prisma.message.findMany.mock.calls[0][0];
    expect(messageArgs.where).toEqual({ transactionId: 'tx_1' });
    expect(messageArgs.take).toBeUndefined();
    expect(messageArgs.orderBy).toEqual([
      { createdAt: 'asc' },
      { id: 'asc' },
    ]);
    expect(messageArgs.select).toEqual({
      id: true,
      senderId: true,
      content: true,
      originalContent: true,
      wasModerated: true,
      readAt: true,
      createdAt: true,
    });
    expect(h.prisma.message.findMany).toHaveBeenCalledTimes(1);
    // Sender ids were the transaction parties, so no extra user query.
    expect(h.prisma.user.findMany).not.toHaveBeenCalled();
  });

  it('keeps the rich transaction payload/order and never selects bank or credential fields', async () => {
    const h = makeTransactionDossierHarness();
    const service = makeService(h.prisma);
    const out = await service.getTransactionDossier('tx_1');

    expect(out.transaction).toMatchObject({
      buyer: { id: 'buyer_1', username: 'buyerone' },
      seller: { id: 'seller_1', username: 'sellerone' },
      listing: { id: 'listing_1', referenceNumber: 'UM000123' },
      order: { id: 'order_1', orderReference: 'GG-ORD-0001' },
    });
    const include = h.prisma.transaction.findUnique.mock.calls[0][0].include;
    expect(include.listing.select.images).toMatchObject({
      take: 1,
      select: { id: true, url: true, isPrimary: true, order: true },
    });
    expect(include.order.select).toMatchObject({
      id: true,
      orderReference: true,
      status: true,
      paymentAttemptExpiresAt: true,
      gatewayCheckoutId: true,
      gatewayPaymentId: true,
      gatewayMerchantRef: true,
      transactions: expect.any(Object),
    });
    expect(JSON.stringify(include)).not.toMatch(
      /bankAccountNumber|bankAccountHolder|bankName|passwordHash|idNumberEncrypted/,
    );
  });
});

describe('Admin Support controller contracts', () => {
  const guarded = [
    [AdminSearchController, 'search'],
    [AdminListingsController, 'getListingDossier'],
    [AdminTransactionsController, 'getTransactionDossier'],
    [AdminOrdersController, 'getOrderDossier'],
  ] as const;

  it('keeps all four support reads behind AdminJwtGuard with private, no-store Cache-Control', () => {
    for (const [ControllerClass, method] of guarded) {
      expect(Reflect.getMetadata(GUARDS_METADATA, ControllerClass)).toContain(
        AdminJwtGuard,
      );
      const handler = (ControllerClass.prototype as unknown as Record<string, unknown>)[
        method
      ];
      expect(handler).toBeDefined();
      expect(
        Reflect.getMetadata(HEADERS_METADATA, handler as object),
      ).toEqual([{ name: 'Cache-Control', value: 'private, no-store' }]);
    }
  });

  it('passes q and an optional numeric limit through to globalSearch', () => {
    const adminService = {
      globalSearch: jest.fn().mockResolvedValue({
        users: [],
        listings: [],
        transactions: [],
        orders: [],
      }),
    };
    const controller = new AdminSearchController(adminService as never);

    controller.search('GG-ORD', '12');
    expect(adminService.globalSearch).toHaveBeenLastCalledWith('GG-ORD', 12);

    controller.search('GG-ORD');
    expect(adminService.globalSearch).toHaveBeenLastCalledWith(
      'GG-ORD',
      undefined,
    );

    controller.search('GG-ORD', '');
    expect(adminService.globalSearch).toHaveBeenLastCalledWith(
      'GG-ORD',
      undefined,
    );
  });
});
