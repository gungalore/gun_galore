// `meilisearch` ships ESM that ts-jest won't transform; SearchService (pulled
// in transitively) only needs the symbol to exist for these unit tests.
jest.mock('meilisearch', () => ({ Meilisearch: class {} }));

import { BadRequestException, NotFoundException } from '@nestjs/common';
import { FeeCalculator } from '../payments/fee.calculator';
import { ListingsService, PUBLIC_LISTING_SELECT } from './listings.service';

/**
 * Unit tests for the browse filter wiring + brand facet added in Phase 1.
 * We instantiate the service with light mocks (only Prisma + Search matter
 * for these paths) and drive the public `browse` / `listBrands` methods.
 * With search disconnected, `browse` routes through the Prisma path so we
 * can assert the exact `where` clause it builds.
 */
describe('ListingsService — browse filters & brand facet', () => {
  let prisma: {
    listing: {
      findMany: jest.Mock;
      count: jest.Mock;
      groupBy: jest.Mock;
    };
  };
  let service: ListingsService;

  beforeEach(() => {
    prisma = {
      listing: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
        groupBy: jest.fn(),
      },
    };
    const search = { isConnected: false };
    service = new ListingsService(
      prisma as never,
      search as never,
      {} as never, // cloudinary
      {} as never, // moderation
      {} as never, // settings
      {} as never, // referenceNumbers
      {} as never, // firearmLicence
      {} as never, // categories
      {} as never, // wishlistAlerts (P5.2)
      { record: jest.fn() } as never, // activity
      // Real calculator, not a stub — it is dependency-free and keeps the
      // BUY_NOW markup maths honest wherever a spec touches pricing.
      new FeeCalculator(),
      { resolveByEntity: jest.fn() } as never, // notifications
      { offerAtListingLive: jest.fn().mockResolvedValue(undefined) } as never, // kyc
    );
  });

  it('passes the make filter into the Prisma where clause', async () => {
    await service.browse({ make: 'Glock' } as never);
    expect(prisma.listing.findMany).toHaveBeenCalledTimes(1);
    const arg = prisma.listing.findMany.mock.calls[0][0];
    expect(arg.where).toMatchObject({ status: 'ACTIVE', make: 'Glock' });
  });

  it('combines make with a price range', async () => {
    await service.browse({
      make: 'CZ',
      minPrice: 100000,
      maxPrice: 500000,
    } as never);
    const arg = prisma.listing.findMany.mock.calls[0][0];
    expect(arg.where.make).toBe('CZ');
    expect(arg.where.price).toEqual({ gte: 100000, lte: 500000 });
  });

  it('omits make from the where clause when not supplied', async () => {
    await service.browse({} as never);
    const arg = prisma.listing.findMany.mock.calls[0][0];
    expect(arg.where.make).toBeUndefined();
    expect(arg.where).toMatchObject({ status: 'ACTIVE' });
  });

  it('excludes listings with no card media from every browse surface', async () => {
    await service.browse({} as never);
    const arg = prisma.listing.findMany.mock.calls[0][0];
    expect(arg.where.OR).toEqual([
      { images: { some: { isPrimary: true } } },
      { video: { is: { status: 'APPROVED', isHero: true } } },
    ]);
  });

  it('listBrands returns distinct makes (most-listed first), dropping blanks/null', async () => {
    prisma.listing.groupBy.mockResolvedValue([
      { make: 'Glock', _count: { make: 9 } },
      { make: 'CZ', _count: { make: 5 } },
      { make: '   ', _count: { make: 2 } },
      { make: null, _count: { make: 1 } },
    ]);
    const brands = await service.listBrands();
    expect(brands).toEqual(['Glock', 'CZ']);
    const arg = prisma.listing.groupBy.mock.calls[0][0];
    expect(arg.where).toMatchObject({ status: 'ACTIVE' });
    expect(arg.orderBy).toEqual({ _count: { make: 'desc' } });
  });

  it('shapes an approved cover video onto browse cards', async () => {
    prisma.listing.findMany.mockResolvedValue([
      {
        id: 'l-video',
        seller: {
          id: 's1',
          username: 'seller',
          phoneVerified: false,
          emailVerifiedAt: null,
          kycIdVerifiedAt: null,
        },
        video: {
          id: 'v1',
          url: 'https://res.cloudinary.com/demo/video/upload/v1/listings/clip.mp4',
          thumbnailUrl:
            'https://res.cloudinary.com/demo/video/upload/so_0/clip.jpg',
          durationSeconds: 8,
          width: 720,
          height: 1280,
          audioEnabled: false,
          isHero: true,
          status: 'APPROVED',
        },
      },
    ]);
    const res = await service.browse({} as never);
    expect(res.listings[0].video).toMatchObject({
      id: 'v1',
      isHero: true,
    });
    expect(res.listings[0].video?.playbackUrl).toContain('listings/clip.mp4');
  });

  it('drops a pending video from browse cards', async () => {
    prisma.listing.findMany.mockResolvedValue([
      {
        id: 'l-pending',
        seller: {
          id: 's1',
          username: 'seller',
          phoneVerified: false,
          emailVerifiedAt: null,
          kycIdVerifiedAt: null,
        },
        video: {
          id: 'v2',
          url: 'https://signed.example/pending',
          audioEnabled: false,
          status: 'PENDING_REVIEW',
        },
      },
    ]);
    const res = await service.browse({} as never);
    expect(res.listings[0].video).toBeNull();
  });
});

/**
 * Regression guard for the public listing-detail leak (2026-07): the
 * unauthenticated GET /listings/:id must not hand out the seller's hidden
 * reserve / auto-accept threshold, the current bidder, the firearm serial +
 * licence-holder real name, the pickup address, or the admin/model moderation
 * internals. The seller (identified by a session token) still gets the fields
 * their edit form + moderation banner need.
 */
describe('ListingsService — findById projection & owner-awareness', () => {
  let prisma: { listing: { findUnique: jest.Mock } };
  let service: ListingsService;

  // Only the fields the service actually reads matter here; the mock stands in
  // for whatever the (allow-listed) select would return.
  const publicRow = (over: Record<string, unknown> = {}) => ({
    id: 'l1',
    status: 'ACTIVE',
    title: 'Test listing',
    // A non-regulated (camping/optics/fishing) listing, so anonymous callers
    // may see it. The members-only case has its own spec —
    // public-visibility.spec.ts — which asserts the 404.
    publicVisible: true,
    seller: { id: 'seller_1' },
    ...over,
  });

  beforeEach(() => {
    prisma = { listing: { findUnique: jest.fn() } };
    service = new ListingsService(
      prisma as never,
      { isConnected: false } as never, // search
      {} as never, // cloudinary
      {} as never, // moderation
      {} as never, // settings
      {} as never, // referenceNumbers
      {} as never, // firearmLicence
      {} as never, // categories
      {} as never, // wishlistAlerts
      { record: jest.fn() } as never, // activity
      // Real calculator, not a stub — it is dependency-free and keeps the
      // BUY_NOW markup maths honest wherever a spec touches pricing.
      new FeeCalculator(),
      { resolveByEntity: jest.fn() } as never, // notifications
      { offerAtListingLive: jest.fn().mockResolvedValue(undefined) } as never, // kyc
    );
  });

  it('the public allowlist never selects hidden/private columns', () => {
    const sel = PUBLIC_LISTING_SELECT as Record<string, unknown>;
    for (const forbidden of [
      'reservePrice',
      'autoAcceptThreshold',
      'currentBidderId',
      'serialNumber',
      'serialPhotoUrl',
      'licencePhotoUrl',
      'licenceHolderName',
      'firearmType',
      'pickupStreet',
      'pickupCity',
      'pickupLat',
      'pickupLng',
      'adminOverrideReason',
      'claudeConfidence',
      'claudeReasons',
      'claudeDecision',
      'claudeOriginalDescription',
      'supplierInsuranceUrl',
      'supplierRegistrationDocUrl',
      'priceDropNotifiedAt',
    ]) {
      expect(sel[forbidden]).toBeUndefined();
    }
    // …but it DOES expose the safe derived signal + public price fields.
    expect(sel.reserveMet).toBe(true);
    expect(sel.currentBid).toBe(true);
    expect(sel.price).toBe(true);
  });

  it('serves an anonymous caller the public projection and no reservePrice', async () => {
    prisma.listing.findUnique.mockResolvedValueOnce(
      publicRow({
        seller: {
          id: 'seller_1',
          phoneVerified: true,
          emailVerifiedAt: new Date('2026-01-01T00:00:00Z'),
          kycStatus: 'VERIFIED',
          kycIdVerifiedAt: new Date('2026-01-02T00:00:00Z'),
        },
      }),
    );

    const result = (await service.findById('l1')) as {
      seller: {
        verification?: {
          phoneVerified: boolean;
          emailVerified: boolean;
          idVerified: boolean;
        };
        phoneVerified?: unknown;
        emailVerifiedAt?: unknown;
        kycStatus?: unknown;
      };
    };

    expect(prisma.listing.findUnique).toHaveBeenCalledTimes(1);
    const call = prisma.listing.findUnique.mock.calls[0][0];
    // The query extends the shared public allowlist with the three detail-only
    // verification columns (converted to booleans before they leave the server).
    expect(call.select).toMatchObject(PUBLIC_LISTING_SELECT);
    expect(call.select.seller.select).toMatchObject({
      ...PUBLIC_LISTING_SELECT.seller.select,
      phoneVerified: true,
      emailVerifiedAt: true,
      kycStatus: true,
    });
    expect(Object.prototype.hasOwnProperty.call(result, 'reservePrice')).toBe(
      false,
    );
    // The three trust ticks are exposed as booleans…
    expect(result.seller.verification).toEqual({
      phoneVerified: true,
      emailVerified: true,
      idVerified: true,
    });
    // …and the raw trust columns are stripped.
    expect(result.seller.phoneVerified).toBeUndefined();
    expect(result.seller.emailVerifiedAt).toBeUndefined();
    expect(result.seller.kycStatus).toBeUndefined();
  });

  it('does not show the public ID tick while full KYC is still PENDING', async () => {
    prisma.listing.findUnique.mockResolvedValueOnce(
      publicRow({
        seller: {
          id: 'seller_1',
          phoneVerified: true,
          emailVerifiedAt: new Date('2026-01-01T00:00:00Z'),
          kycStatus: 'PENDING',
          kycIdVerifiedAt: new Date('2026-01-02T00:00:00Z'),
        },
      }),
    );

    const result = (await service.findById('l1')) as {
      seller: { verification: { idVerified: boolean } };
    };

    // The ID-lookup timestamp is an internal intermediate step. Only a
    // VERIFIED KYC status may surface the public ID badge.
    expect(result.seller.verification.idVerified).toBe(false);
  });

  it('adds the owner-only fields for the seller viewing their own listing', async () => {
    prisma.listing.findUnique
      .mockResolvedValueOnce(publicRow())
      .mockResolvedValueOnce({
        reservePrice: 500000,
        autoAcceptThreshold: null,
        claudeDecision: 'APPROVE',
        claudeReasons: [],
        claudeAutoFixApplied: false,
      });

    const result = (await service.findById('l1', 'seller_1')) as {
      reservePrice?: number;
    };

    expect(prisma.listing.findUnique).toHaveBeenCalledTimes(2);
    const extrasSelect = prisma.listing.findUnique.mock.calls[1][0].select;
    expect(extrasSelect.reservePrice).toBe(true);
    expect(extrasSelect.autoAcceptThreshold).toBe(true);
    expect(extrasSelect.claudeReasons).toBe(true);
    expect(result.reservePrice).toBe(500000);
  });

  it('does NOT add owner fields for a signed-in NON-owner', async () => {
    prisma.listing.findUnique.mockResolvedValueOnce(publicRow());

    const result = await service.findById('l1', 'some_other_user');

    expect(prisma.listing.findUnique).toHaveBeenCalledTimes(1); // no extras query
    expect(Object.prototype.hasOwnProperty.call(result, 'reservePrice')).toBe(
      false,
    );
  });

  it('404s a non-public status (PENDING_REVIEW) for a non-owner', async () => {
    prisma.listing.findUnique.mockResolvedValueOnce(
      publicRow({ status: 'PENDING_REVIEW' }),
    );

    await expect(service.findById('l1', 'some_other_user')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('lets the owner view their own non-public (PENDING_REVIEW) listing', async () => {
    prisma.listing.findUnique
      .mockResolvedValueOnce(publicRow({ status: 'PENDING_REVIEW' }))
      .mockResolvedValueOnce({
        reservePrice: null,
        autoAcceptThreshold: null,
        claudeDecision: 'HUMAN_REVIEW',
        claudeReasons: ['flagged for review'],
        claudeAutoFixApplied: false,
      });

    const result = (await service.findById('l1', 'seller_1')) as {
      status: string;
      claudeReasons?: string[];
    };

    expect(result.status).toBe('PENDING_REVIEW');
    expect(result.claudeReasons).toEqual(['flagged for review']);
  });

  it('404s a missing listing', async () => {
    prisma.listing.findUnique.mockResolvedValueOnce(null);
    await expect(service.findById('nope')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

/**
 * Guard for the cancel-side of the money-in-flight bug: a seller must NOT be
 * able to cancel a listing that a buyer is paying for (PAYMENT_PENDING) or one
 * that has already sold. Cancelling a PAYMENT_PENDING auction killed the
 * winner's checkout with no sweep/strike/runner-up path, and a live Ozow
 * payment could still land and flip CANCELLED→SOLD.
 */
describe('ListingsService — distanceToBuyer (W3)', () => {
  function make(select: Record<string, unknown> | null) {
    const prisma = { listing: { findUnique: jest.fn().mockResolvedValue(select) } };
    const service = new ListingsService(
      prisma as never,
      { isConnected: false } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { record: jest.fn() } as never,
      new FeeCalculator(),
      { resolveByEntity: jest.fn() } as never, // notifications
      { offerAtListingLive: jest.fn().mockResolvedValue(undefined) } as never, // kyc
    );
    return { service, prisma };
  }

  it('returns a 5 km-snapped distance from the pickup point', async () => {
    // ~11 km apart → snaps to 10.
    const { service } = make({
      isFirearm: false,
      pickupLat: -33.8,
      pickupLng: 18.4,
      plannedDealerLat: null,
      plannedDealerLng: null,
    });
    const r = await service.distanceToBuyer('L1', -33.9, 18.4);
    expect(r.distanceKm).toBe(10);
  });

  it('uses the planned dealer location for a firearm', async () => {
    const { service } = make({
      isFirearm: true,
      pickupLat: -33.9,
      pickupLng: 18.4,
      plannedDealerLat: -26.2041,
      plannedDealerLng: 28.0473,
    });
    const r = await service.distanceToBuyer('L1', -33.9249, 18.4241);
    expect(r.distanceKm).toBeGreaterThan(1200);
  });

  it('returns null when coordinates are missing (never leaks them)', async () => {
    const { service } = make({
      isFirearm: false,
      pickupLat: null,
      pickupLng: null,
      plannedDealerLat: null,
      plannedDealerLng: null,
    });
    expect(await service.distanceToBuyer('L1', -33.9, 18.4)).toEqual({
      distanceKm: null,
    });
  });

  it('batch: one query, snapped distances keyed by id, unknown ids null', async () => {
    const prisma = {
      listing: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'L1',
            isFirearm: false,
            pickupLat: -33.8,
            pickupLng: 18.4,
            plannedDealerLat: null,
            plannedDealerLng: null,
          },
          {
            id: 'L2',
            isFirearm: true,
            pickupLat: -33.9,
            pickupLng: 18.4,
            plannedDealerLat: -26.2041,
            plannedDealerLng: 28.0473,
          },
          {
            id: 'L3',
            isFirearm: false,
            pickupLat: null,
            pickupLng: null,
            plannedDealerLat: null,
            plannedDealerLng: null,
          },
        ]),
      },
    };
    const service = new ListingsService(
      prisma as never,
      { isConnected: false } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { record: jest.fn() } as never,
      new FeeCalculator(),
      { resolveByEntity: jest.fn() } as never,
      { offerAtListingLive: jest.fn().mockResolvedValue(undefined) } as never,
    );

    const result = await service.distancesToBuyer(
      ['L1', 'L2', 'L3', 'MISSING'],
      -33.9,
      18.4,
    );

    // ONE query for the whole page.
    expect(prisma.listing.findMany).toHaveBeenCalledTimes(1);
    expect(result.distances.L1).toBe(10);
    // Dealer location for the firearm, snapped like the single endpoint.
    expect(result.distances.L2).toBeGreaterThan(1200);
    expect(result.distances.L3).toBeNull();
    expect(result.distances.MISSING).toBeNull();
    // No coordinates ever come back.
    expect(JSON.stringify(result)).not.toContain('pickupLat');
    expect(JSON.stringify(result)).not.toContain('plannedDealer');
  });

  it('batch: caps the request at 50 ids', async () => {
    const prisma = {
      listing: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = new ListingsService(
      prisma as never,
      { isConnected: false } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { record: jest.fn() } as never,
      new FeeCalculator(),
      { resolveByEntity: jest.fn() } as never,
      { offerAtListingLive: jest.fn().mockResolvedValue(undefined) } as never,
    );
    await expect(
      service.distancesToBuyer(
        Array.from({ length: 51 }, (_, i) => `L${i}`),
        -33.9,
        18.4,
      ),
    ).rejects.toThrow(/50/i);
    expect(prisma.listing.findMany).not.toHaveBeenCalled();
  });
});

describe('ListingsService — cancel status guard', () => {
  let prisma: {
    user: { findUnique: jest.Mock };
    listing: {
      findUnique: jest.Mock;
      updateMany: jest.Mock;
      findUniqueOrThrow: jest.Mock;
    };
  };
  let search: { deleteDocument: jest.Mock };
  let service: ListingsService;

  beforeEach(() => {
    prisma = {
      user: { findUnique: jest.fn().mockResolvedValue({ id: 'u1' }) },
      listing: {
        findUnique: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 'l1' }),
      },
    };
    search = { deleteDocument: jest.fn() };
    service = new ListingsService(
      prisma as never,
      search as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { record: jest.fn() } as never,
      new FeeCalculator(),
      { resolveByEntity: jest.fn() } as never, // notifications
      { offerAtListingLive: jest.fn().mockResolvedValue(undefined) } as never, // kyc
    );
  });

  const owned = (status: string) => prisma.listing.findUnique.mockResolvedValue({
    id: 'l1',
    sellerId: 'u1',
    status,
  });

  it('rejects cancelling a PAYMENT_PENDING listing', async () => {
    owned('PAYMENT_PENDING');
    await expect(service.cancel('l1', 'u1')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(prisma.listing.updateMany).not.toHaveBeenCalled();
  });

  it('rejects cancelling a SOLD listing', async () => {
    owned('SOLD');
    await expect(service.cancel('l1', 'u1')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(prisma.listing.updateMany).not.toHaveBeenCalled();
  });

  it('cancels an ACTIVE listing atomically, guarded against a mid-flight reserve', async () => {
    owned('ACTIVE');
    await service.cancel('l1', 'u1');

    const arg = prisma.listing.updateMany.mock.calls[0][0];
    expect(arg.data).toEqual({ status: 'CANCELLED' });
    expect(arg.where.status).toEqual({
      notIn: ['PAYMENT_PENDING', 'SOLD'],
    });
    expect(search.deleteDocument).toHaveBeenCalled();
  });

  it('surfaces a conflict when the atomic guard loses (buyer reserved first)', async () => {
    owned('ACTIVE');
    prisma.listing.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.cancel('l1', 'u1')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(search.deleteDocument).not.toHaveBeenCalled();
  });

  // ── 2026-11 auction audit H4: bids are commitments, not decoration ────
  const ownedAuction = (bidCount: number) =>
    prisma.listing.findUnique.mockResolvedValue({
      id: 'l1',
      sellerId: 'u1',
      status: 'ACTIVE',
      listingType: 'AUCTION',
      bidCount,
    });

  it('refuses to cancel an auction that has bids', async () => {
    ownedAuction(3);
    await expect(service.cancel('l1', 'u1')).rejects.toMatchObject({
      response: { code: 'listing-locked-by-bids' },
    });
    expect(prisma.listing.updateMany).not.toHaveBeenCalled();
  });

  it('cancels a bid-less auction, stamps endedAt and re-asserts bidCount=0', async () => {
    ownedAuction(0);
    await service.cancel('l1', 'u1');

    const arg = prisma.listing.updateMany.mock.calls[0][0];
    expect(arg.data.status).toBe('CANCELLED');
    expect(arg.data.endedAt).toBeInstanceOf(Date);
    expect(arg.where).toMatchObject({ id: 'l1', bidCount: 0 });
  });
});

// ── 2026-11 marketplace audit M8: the edit-lock probe is owner-only ─────
describe('ListingsService — edit-lock ownership', () => {
  function make(listing: Record<string, unknown> | null) {
    const prisma = {
      listing: { findUnique: jest.fn().mockResolvedValue(listing) },
      offer: { findFirst: jest.fn().mockResolvedValue(null) },
      checkoutHold: { count: jest.fn().mockResolvedValue(0) },
      transaction: { count: jest.fn().mockResolvedValue(0) },
    };
    const service = new ListingsService(
      prisma as never,
      { isConnected: false } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { record: jest.fn() } as never,
      new FeeCalculator(),
      { resolveByEntity: jest.fn() } as never,
      { offerAtListingLive: jest.fn().mockResolvedValue(undefined) } as never,
    );
    return { service, prisma };
  }

  const row = {
    id: 'L1',
    sellerId: 'owner1',
    listingType: 'BUY_NOW',
    status: 'ACTIVE',
    bidCount: 0,
    acceptsOffers: true,
  };

  it('gives a non-owner the same generic answer as a missing row', async () => {
    const { service, prisma } = make(row as never);
    const asStranger = await service.getEditLockState('L1', 'someone-else');
    expect(asStranger).toMatchObject({ canEdit: false, code: 'not-found' });
    const anonymous = await service.getEditLockState('L1');
    expect(anonymous).toMatchObject({ canEdit: false, code: 'not-found' });
    expect(prisma.listing.findUnique).toHaveBeenCalledTimes(1);
  });

  it('tells the owner the truth (including the auction bid lock)', async () => {
    const { service } = make({ ...row, listingType: 'AUCTION', bidCount: 2 } as never);
    const state = await service.getEditLockState('L1', 'owner1');
    expect(state.canEdit).toBe(false);
    expect(state.code).toBe('listing-locked-by-bids');
  });
});
