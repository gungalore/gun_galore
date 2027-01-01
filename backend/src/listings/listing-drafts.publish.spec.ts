jest.mock('meilisearch', () => ({ Meilisearch: class {} }));

import {
  BadRequestException,
  ConflictException,
  GoneException,
  NotFoundException,
} from '@nestjs/common';
import { ListingsService } from './listings.service';
import { FeeCalculator } from '../payments/fee.calculator';
import { DRAFT_TTL_MS } from './listing-drafts.util';

const NOW = new Date('2027-01-01T10:00:00.000Z');

function makeDraftMedia(overrides: Record<string, unknown> = {}) {
  return {
    id: 'i1',
    draftId: 'draft-1',
    userId: 'user-1',
    kind: 'LISTING_IMAGE' as const,
    url: 'https://res.cloudinary.com/demo/image/upload/v1/listings/one.jpg',
    publicId: 'gg/listings/one',
    position: 0,
    createdAt: NOW,
    ...overrides,
  };
}

function makeDraft(overrides: Record<string, unknown> = {}) {
  return {
    id: 'draft-1',
    userId: 'user-1',
    payload: { title: 'A valid listing title' },
    step: 4,
    revision: 5,
    schemaVersion: 1,
    expiresAt: new Date(Date.now() + DRAFT_TTL_MS),
    createdAt: NOW,
    updatedAt: NOW,
    media: [] as ReturnType<typeof makeDraftMedia>[],
    ...overrides,
  };
}

function baseDto(overrides: Record<string, unknown> = {}) {
  return {
    title: 'A valid listing title',
    description: 'A valid description for this listing item.',
    price: 100000,
    listingType: 'BUY_NOW',
    categoryId: 'cat-1',
    condition: 'GOOD',
    province: 'GAUTENG',
    passFeeToBuyer: false,
    shippingMethods: ['COURIER'],
    pickupStreet: '1 Main Road',
    pickupCity: 'Cape Town',
    pickupPostalCode: '8001',
    weightGrams: 1000,
    lengthCm: 20,
    widthCm: 10,
    heightCm: 10,
    imageCount: 2,
    ...overrides,
  };
}

async function captureError(promise: Promise<unknown>): Promise<never> {
  try {
    await promise;
  } catch (err) {
    return err as never;
  }
  throw new Error('Expected the promise to reject');
}

describe('ListingsService.create — Sell-draft publish integration', () => {
  let prisma: {
    user: { findUnique: jest.Mock };
    category: { findUnique: jest.Mock };
    listing: { create: jest.Mock };
    listingImage: { create: jest.Mock; deleteMany: jest.Mock };
    listingDraft: { findFirst: jest.Mock; deleteMany: jest.Mock };
    $transaction: jest.Mock;
  };
  let cloudinary: {
    uploadImage: jest.Mock;
    deleteImage: jest.Mock;
    isConfigured: jest.Mock;
  };
  let moderation: { moderate: jest.Mock; screenImage: jest.Mock };
  let settings: { get: jest.Mock };
  let referenceNumbers: { allocateForListing: jest.Mock };
  let firearmLicence: { verify: jest.Mock };
  let categories: { getEffectiveAttributes: jest.Mock };
  let notifications: { firstListingLive: jest.Mock };
  let service: ListingsService;
  let listing: Record<string, unknown>;
  let category: Record<string, unknown>;
  let user: Record<string, unknown>;
  let cancelSpy: jest.SpyInstance;
  let reindexSpy: jest.SpyInstance;

  beforeEach(() => {
    user = {
      id: 'user-1',
      firstName: 'Test',
      lastName: 'Seller',
      email: 'seller@example.com',
      accountClosedAt: null,
      isBanned: false,
      sellingBannedAt: null,
      emailVerifiedAt: NOW,
      phone: '+27123456789',
      phoneVerified: true,
    };
    category = {
      id: 'cat-1',
      name: 'Rifles',
      slug: 'rifles',
      parentId: null,
      parent: null,
      isFirearm: false,
      isActive: true,
      availableSecondhand: true,
      collectionOnly: false,
      requiresPapers: false,
      showTestedWorkingAttestation: false,
      publicVisible: true,
    };
    listing = {
      id: 'listing-1',
      sellerId: 'user-1',
      categoryId: 'cat-1',
      status: 'ACTIVE',
      listingType: 'BUY_NOW',
      isFirearm: false,
      isDealListing: false,
      images: [],
    };

    prisma = {
      user: { findUnique: jest.fn().mockResolvedValue(user) },
      category: { findUnique: jest.fn().mockResolvedValue(category) },
      listing: { create: jest.fn().mockResolvedValue(listing) },
      listingImage: {
        create: jest.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
          id: `listing-image-${data.order}`,
          createdAt: NOW,
          ...data,
        })),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      listingDraft: {
        findFirst: jest.fn(),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      $transaction: jest.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
    };
    cloudinary = {
      uploadImage: jest.fn(),
      deleteImage: jest.fn().mockResolvedValue(undefined),
      isConfigured: jest.fn().mockReturnValue(true),
    };
    moderation = {
      moderate: jest.fn().mockResolvedValue({
        decision: 'APPROVE',
        confidence: 0.99,
        reasons: [],
      }),
      screenImage: jest.fn(),
    };
    settings = { get: jest.fn().mockResolvedValue(100) };
    referenceNumbers = {
      allocateForListing: jest.fn().mockResolvedValue('UM000123'),
    };
    firearmLicence = {
      verify: jest.fn().mockResolvedValue({
        gate: 'OK',
        licenceExpiresAt: new Date('2030-01-01T00:00:00.000Z'),
        licenceHolderName: 'Test Seller',
      }),
    };
    categories = { getEffectiveAttributes: jest.fn().mockResolvedValue([]) };
    notifications = {
      firstListingLive: jest.fn().mockResolvedValue(undefined),
    };

    service = new ListingsService(
      prisma as never,
      { isConnected: false, addDocuments: jest.fn(), deleteDocument: jest.fn() } as never,
      cloudinary as never,
      moderation as never,
      settings as never,
      referenceNumbers as never,
      firearmLicence as never,
      categories as never,
      {} as never,
      { record: jest.fn() } as never,
      new FeeCalculator(),
      notifications as never,
      { offerAtListingLive: jest.fn() } as never,
    );
    cancelSpy = jest.spyOn(service, 'cancel').mockResolvedValue({} as never);
    reindexSpy = jest.spyOn(service, 'reindexById').mockResolvedValue(undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  // ───────────────────────────── Success ───────────────────────────────────

  it('attaches staged photos in the requested order and promotes the draft WITHOUT deleting Cloudinary assets', async () => {
    const i1 = makeDraftMedia({
      id: 'i1',
      url: 'https://res.cloudinary.com/demo/image/upload/v1/listings/one.jpg',
      publicId: 'gg/listings/one',
      position: 1,
      createdAt: new Date(NOW.getTime() + 1000),
    });
    const i2 = makeDraftMedia({
      id: 'i2',
      url: 'https://res.cloudinary.com/demo/image/upload/v1/listings/two.jpg',
      publicId: 'gg/listings/two',
      position: 0,
    });
    prisma.listingDraft.findFirst.mockResolvedValue(
      makeDraft({ media: [i1, i2] }),
    );

    const res = await service.create(
      'user-1',
      baseDto({
        draftId: 'draft-1',
        stagedImageIds: ['i2', 'i1'],
        imageCount: 2,
      }) as never,
    );

    // Draft lookup is owner-scoped.
    expect(prisma.listingDraft.findFirst).toHaveBeenCalledWith({
      where: { id: 'draft-1', userId: 'user-1' },
      include: { media: true },
    });

    // ListingImage rows: order follows stagedImageIds, first is primary.
    expect(prisma.listingImage.create).toHaveBeenCalledTimes(2);
    expect(prisma.listingImage.create).toHaveBeenNthCalledWith(1, {
      data: {
        listingId: 'listing-1',
        url: i2.url,
        publicId: 'gg/listings/two',
        order: 0,
        isPrimary: true,
      },
    });
    expect(prisma.listingImage.create).toHaveBeenNthCalledWith(2, {
      data: {
        listingId: 'listing-1',
        url: i1.url,
        publicId: 'gg/listings/one',
        order: 1,
        isPrimary: false,
      },
    });

    // Promotion = deleting the draft row (media cascades); no asset deletion.
    expect(prisma.listingDraft.deleteMany).toHaveBeenCalledWith({
      where: { id: 'draft-1', userId: 'user-1', revision: 5 },
    });
    expect(cloudinary.deleteImage).not.toHaveBeenCalled();
    expect(cloudinary.uploadImage).not.toHaveBeenCalled();
    expect(cancelSpy).not.toHaveBeenCalled();

    expect((res as never as { images: unknown[] }).images).toHaveLength(2);
    expect(
      (res as never as { images: Array<{ isPrimary: boolean; order: number }> }).images.map(
        (image) => [image.order, image.isPrimary],
      ),
    ).toEqual([
      [0, true],
      [1, false],
    ]);
    expect(reindexSpy).toHaveBeenCalledWith('listing-1');
    expect(notifications.firstListingLive).toHaveBeenCalledWith('listing-1');
  });

  it('resolves staged firearm proof URLs into the SAME fields the Claude vision check and Listing columns use', async () => {
    category.isFirearm = true;
    const img = makeDraftMedia({ id: 'img-1' });
    const serial = makeDraftMedia({
      id: 'serial-1',
      kind: 'SERIAL_PROOF',
      url: 'https://res.cloudinary.com/demo/image/upload/v1/firearm-docs/user-1/serial.jpg',
      publicId: 'gg/firearm-docs/user-1/serial',
    });
    const licence = makeDraftMedia({
      id: 'licence-1',
      kind: 'LICENCE_PROOF',
      url: 'https://res.cloudinary.com/demo/image/upload/v1/firearm-docs/user-1/licence.jpg',
      publicId: 'gg/firearm-docs/user-1/licence',
    });
    prisma.listingDraft.findFirst.mockResolvedValue(
      makeDraft({ media: [img, serial, licence] }),
    );

    const res = await service.create(
      'user-1',
      baseDto({
        draftId: 'draft-1',
        stagedImageIds: ['img-1'],
        stagedSerialProofId: 'serial-1',
        stagedLicenceProofId: 'licence-1',
        imageCount: 1,
        serialNumber: 'ABC123',
        shippingMethods: ['PRIVATE_ARRANGE'],
        privateArrangeConsent: true,
      }) as never,
    );

    expect(firearmLicence.verify).toHaveBeenCalledWith({
      typedSerial: 'ABC123',
      serialPhotoUrl: serial.url,
      licencePhotoUrl: licence.url,
      sellerName: 'Test Seller',
    });
    const createArg = prisma.listing.create.mock.calls[0][0];
    expect(createArg.data.serialPhotoUrl).toBe(serial.url);
    expect(createArg.data.licencePhotoUrl).toBe(licence.url);
    expect(createArg.data.licenceHolderName).toBe('Test Seller');
    expect(createArg.data.serialNumber).toBe('ABC123');

    expect(prisma.listingImage.create).toHaveBeenCalledTimes(1);
    expect(prisma.listingDraft.deleteMany).toHaveBeenCalledWith({
      where: { id: 'draft-1', userId: 'user-1', revision: 5 },
    });
    expect(cloudinary.deleteImage).not.toHaveBeenCalled();
    expect(cancelSpy).not.toHaveBeenCalled();
    expect((res as never as { images: unknown[] }).images).toHaveLength(1);
  });

  it('still accepts existing serialPhotoUrl/licencePhotoUrl fields for a draft with only staged photos', async () => {
    category.isFirearm = true;
    const img = makeDraftMedia({ id: 'img-1' });
    prisma.listingDraft.findFirst.mockResolvedValue(makeDraft({ media: [img] }));

    await service.create(
      'user-1',
      baseDto({
        draftId: 'draft-1',
        stagedImageIds: ['img-1'],
        imageCount: 1,
        serialNumber: 'ABC123',
        serialPhotoUrl: 'https://example.com/serial-legacy.jpg',
        licencePhotoUrl: 'https://example.com/licence-legacy.jpg',
        shippingMethods: ['PRIVATE_ARRANGE'],
        privateArrangeConsent: true,
      }) as never,
    );

    expect(firearmLicence.verify).toHaveBeenCalledWith({
      typedSerial: 'ABC123',
      serialPhotoUrl: 'https://example.com/serial-legacy.jpg',
      licencePhotoUrl: 'https://example.com/licence-legacy.jpg',
      sellerName: 'Test Seller',
    });
  });

  // ─────────────────────────── Failure / rollback ──────────────────────────

  it('if attaching images fails: keeps the draft/media, rolls back the half-created listing, never deletes Cloudinary assets', async () => {
    const i1 = makeDraftMedia({ id: 'i1' });
    const i2 = makeDraftMedia({ id: 'i2', position: 1 });
    prisma.listingDraft.findFirst.mockResolvedValue(
      makeDraft({ media: [i1, i2] }),
    );
    prisma.$transaction.mockRejectedValue(new Error('image attach failed'));

    const err = await captureError(
      service.create(
        'user-1',
        baseDto({
          draftId: 'draft-1',
          stagedImageIds: ['i1', 'i2'],
          imageCount: 2,
        }) as never,
      ),
    );

    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toBe('image attach failed');
    // Draft + media untouched (promotion never ran).
    expect(prisma.listingDraft.deleteMany).not.toHaveBeenCalled();
    // No Cloudinary deletion at any point.
    expect(cloudinary.deleteImage).not.toHaveBeenCalled();
    // Half-created listing rolled back like DELETE /listings/:id.
    expect(prisma.listingImage.deleteMany).toHaveBeenCalledWith({
      where: { listingId: 'listing-1' },
    });
    expect(cancelSpy).toHaveBeenCalledWith('listing-1', 'user-1');
    // No post-publish side effects.
    expect(reindexSpy).not.toHaveBeenCalled();
    expect(notifications.firstListingLive).not.toHaveBeenCalled();
  });

  it('if the draft changed during publish (promotion count 0): 409 DRAFT_CONFLICT, keeps draft, rolls back listing, no asset deletes', async () => {
    const i1 = makeDraftMedia({ id: 'i1' });
    const i2 = makeDraftMedia({ id: 'i2', position: 1 });
    prisma.listingDraft.findFirst.mockResolvedValue(
      makeDraft({ media: [i1, i2] }),
    );
    prisma.listingDraft.deleteMany.mockResolvedValue({ count: 0 });

    const err = await captureError(
      service.create(
        'user-1',
        baseDto({
          draftId: 'draft-1',
          stagedImageIds: ['i1', 'i2'],
          imageCount: 2,
        }) as never,
      ),
    );

    expect(err).toBeInstanceOf(ConflictException);
    expect((err as ConflictException).getResponse()).toMatchObject({
      code: 'DRAFT_CONFLICT',
    });
    expect(prisma.listingImage.deleteMany).toHaveBeenCalledWith({
      where: { listingId: 'listing-1' },
    });
    expect(cancelSpy).toHaveBeenCalledWith('listing-1', 'user-1');
    expect(cloudinary.deleteImage).not.toHaveBeenCalled();
    expect(reindexSpy).not.toHaveBeenCalled();
    expect(notifications.firstListingLive).not.toHaveBeenCalled();
  });

  it('if staged media changed during publish (revision unchanged — media ops do not bump it): 409 DRAFT_CONFLICT, keeps draft/media, rolls back listing, no asset deletes', async () => {
    const i1 = makeDraftMedia({ id: 'i1', position: 0 });
    const i2 = makeDraftMedia({ id: 'i2', position: 1 });
    prisma.listingDraft.findFirst
      .mockResolvedValueOnce(makeDraft({ media: [i1, i2] }))
      // Same revision 5: a photo was staged during publish, and media staging
      // refreshes expiry only — so the media-set re-check is what catches it.
      .mockResolvedValueOnce(
        makeDraft({
          revision: 5,
          media: [i1, i2, makeDraftMedia({ id: 'i3', position: 2 })],
        }),
      );

    const err = await captureError(
      service.create(
        'user-1',
        baseDto({
          draftId: 'draft-1',
          stagedImageIds: ['i1', 'i2'],
          imageCount: 2,
        }) as never,
      ),
    );

    expect(err).toBeInstanceOf(ConflictException);
    expect((err as ConflictException).getResponse()).toMatchObject({
      code: 'DRAFT_CONFLICT',
    });
    expect(prisma.listingDraft.deleteMany).not.toHaveBeenCalled();
    expect(cloudinary.deleteImage).not.toHaveBeenCalled();
    expect(prisma.listingImage.deleteMany).toHaveBeenCalledWith({
      where: { listingId: 'listing-1' },
    });
    expect(cancelSpy).toHaveBeenCalledWith('listing-1', 'user-1');
    expect(reindexSpy).not.toHaveBeenCalled();
    expect(notifications.firstListingLive).not.toHaveBeenCalled();
  });

  it('a rollback failure is logged and does not mask the original publish error or delete assets', async () => {
    const i1 = makeDraftMedia({ id: 'i1' });
    const i2 = makeDraftMedia({ id: 'i2', position: 1 });
    prisma.listingDraft.findFirst.mockResolvedValue(
      makeDraft({ media: [i1, i2] }),
    );
    prisma.$transaction.mockRejectedValue(new Error('image attach failed'));
    cancelSpy.mockRejectedValue(new Error('cancel failed'));

    const err = await captureError(
      service.create(
        'user-1',
        baseDto({
          draftId: 'draft-1',
          stagedImageIds: ['i1', 'i2'],
          imageCount: 2,
        }) as never,
      ),
    );

    expect((err as Error).message).toBe('image attach failed');
    expect(prisma.listingDraft.deleteMany).not.toHaveBeenCalled();
    expect(cloudinary.deleteImage).not.toHaveBeenCalled();
  });

  // ─────────────────────── Non-draft path unchanged ────────────────────────

  it('non-draft POST /listings is unchanged: no draft lookup, no image attachment, no draft promotion', async () => {
    const res = await service.create('user-1', baseDto() as never);

    expect(res).toBe(listing);
    expect(prisma.listingDraft.findFirst).not.toHaveBeenCalled();
    expect(prisma.listingDraft.deleteMany).not.toHaveBeenCalled();
    expect(prisma.listingImage.create).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(cloudinary.deleteImage).not.toHaveBeenCalled();
    expect(cancelSpy).not.toHaveBeenCalled();
    expect(reindexSpy).not.toHaveBeenCalled();
  });

  it('rejects staged ids without a draftId (non-draft flow untouched)', async () => {
    const err = await captureError(
      service.create(
        'user-1',
        baseDto({ stagedImageIds: ['i1'], imageCount: 1 }) as never,
      ),
    );
    expect(err).toBeInstanceOf(BadRequestException);
    expect(prisma.listing.create).not.toHaveBeenCalled();
    expect(cloudinary.deleteImage).not.toHaveBeenCalled();
  });

  // ─────────────────────────── Draft validation ────────────────────────────

  it('returns 410 DRAFT_EXPIRED for an expired draft (no listing, no asset deletion)', async () => {
    prisma.listingDraft.findFirst.mockResolvedValue(
      makeDraft({
        expiresAt: new Date(Date.now() - 1),
        media: [makeDraftMedia({ id: 'i1' })],
      }),
    );

    const err = await captureError(
      service.create(
        'user-1',
        baseDto({
          draftId: 'draft-1',
          stagedImageIds: ['i1'],
          imageCount: 1,
        }) as never,
      ),
    );

    expect(err).toBeInstanceOf(GoneException);
    expect((err as GoneException).getStatus()).toBe(410);
    expect((err as GoneException).getResponse()).toMatchObject({
      code: 'DRAFT_EXPIRED',
    });
    expect(prisma.listing.create).not.toHaveBeenCalled();
    expect(cloudinary.deleteImage).not.toHaveBeenCalled();
  });

  it('returns 404 for a missing draft or one belonging to another member (owner-scoped lookup)', async () => {
    prisma.listingDraft.findFirst.mockResolvedValue(null);

    const err = await captureError(
      service.create(
        'user-1',
        baseDto({
          draftId: 'other-users-draft',
          stagedImageIds: ['i1'],
          imageCount: 1,
        }) as never,
      ),
    );

    expect(err).toBeInstanceOf(NotFoundException);
    expect(prisma.listingDraft.findFirst).toHaveBeenCalledWith({
      where: { id: 'other-users-draft', userId: 'user-1' },
      include: { media: true },
    });
    expect(prisma.listing.create).not.toHaveBeenCalled();
    expect(cloudinary.deleteImage).not.toHaveBeenCalled();
  });

  it('rejects an image count mismatch before creating anything', async () => {
    prisma.listingDraft.findFirst.mockResolvedValue(
      makeDraft({ media: [makeDraftMedia({ id: 'i1' })] }),
    );

    const err = await captureError(
      service.create(
        'user-1',
        baseDto({
          draftId: 'draft-1',
          stagedImageIds: ['i1'],
          imageCount: 2,
        }) as never,
      ),
    );

    expect(err).toBeInstanceOf(BadRequestException);
    expect(prisma.listing.create).not.toHaveBeenCalled();
    expect(prisma.listingImage.create).not.toHaveBeenCalled();
  });

  it('rejects a publish that leaves a staged row unreferenced (would orphan its asset)', async () => {
    prisma.listingDraft.findFirst.mockResolvedValue(
      makeDraft({
        media: [
          makeDraftMedia({ id: 'i1', position: 0 }),
          makeDraftMedia({ id: 'i2', position: 1 }),
        ],
      }),
    );

    const err = await captureError(
      service.create(
        'user-1',
        baseDto({
          draftId: 'draft-1',
          stagedImageIds: ['i1'],
          imageCount: 1,
        }) as never,
      ),
    );

    expect(err).toBeInstanceOf(BadRequestException);
    expect(prisma.listing.create).not.toHaveBeenCalled();
  });

  it('rejects unknown / wrong-kind staged ids and missing firearm proofs without bypassing validation', async () => {
    prisma.listingDraft.findFirst.mockResolvedValue(
      makeDraft({ media: [makeDraftMedia({ id: 'i1' })] }),
    );
    const unknown = await captureError(
      service.create(
        'user-1',
        baseDto({
          draftId: 'draft-1',
          stagedImageIds: ['not-on-this-draft'],
          imageCount: 1,
        }) as never,
      ),
    );
    expect(unknown).toBeInstanceOf(BadRequestException);

    prisma.listingDraft.findFirst.mockResolvedValue(
      makeDraft({
        media: [
          makeDraftMedia({ id: 'i1' }),
          makeDraftMedia({
            id: 'licence-1',
            kind: 'LICENCE_PROOF',
            url: 'https://example.com/licence.jpg',
            publicId: 'gg/licence',
            position: 0,
          }),
        ],
      }),
    );
    const wrongKind = await captureError(
      service.create(
        'user-1',
        baseDto({
          draftId: 'draft-1',
          stagedImageIds: ['i1'],
          stagedSerialProofId: 'licence-1',
          imageCount: 1,
        }) as never,
      ),
    );
    expect(wrongKind).toBeInstanceOf(BadRequestException);

    // Firearm draft with a photo but no proofs at all: the existing firearm
    // validation still fires (verify is never reached).
    category.isFirearm = true;
    prisma.listingDraft.findFirst.mockResolvedValue(
      makeDraft({ media: [makeDraftMedia({ id: 'i1' })] }),
    );
    const missingProofs = await captureError(
      service.create(
        'user-1',
        baseDto({
          draftId: 'draft-1',
          stagedImageIds: ['i1'],
          imageCount: 1,
          serialNumber: 'ABC123',
          shippingMethods: ['PRIVATE_ARRANGE'],
          privateArrangeConsent: true,
        }) as never,
      ),
    );
    expect(missingProofs).toBeInstanceOf(BadRequestException);
    expect(firearmLicence.verify).not.toHaveBeenCalled();
    expect(prisma.listing.create).not.toHaveBeenCalled();
  });
});
