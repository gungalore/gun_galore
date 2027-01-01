import {
  BadRequestException,
  ConflictException,
  GoneException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ListingDraftsService } from './listing-drafts.service';
import { DRAFT_TTL_MS } from './listing-drafts.util';

const NOW = new Date('2027-01-01T10:00:00.000Z');
const TTL = DRAFT_TTL_MS;
const later = (ms: number) => new Date(NOW.getTime() + ms);

function makeFile(overrides: Partial<Express.Multer.File> = {}): Express.Multer.File {
  const buffer = Buffer.from('fake-jpeg-bytes');
  return {
    fieldname: 'file',
    originalname: 'photo.jpg',
    encoding: '7bit',
    mimetype: 'image/jpeg',
    buffer,
    size: buffer.length,
    stream: undefined as never,
    destination: '',
    filename: '',
    path: '',
    ...overrides,
  } as Express.Multer.File;
}

function mediaRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'media-1',
    draftId: 'draft-1',
    userId: 'user-1',
    kind: 'LISTING_IMAGE' as const,
    url: 'https://res.cloudinary.com/demo/image/upload/v1/listings/a.jpg',
    publicId: 'gg/listings/a',
    position: 0,
    createdAt: NOW,
    ...overrides,
  };
}

function draftRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'draft-1',
    userId: 'user-1',
    payload: { title: 'My rifle' },
    step: 2,
    revision: 3,
    schemaVersion: 1,
    expiresAt: later(TTL),
    createdAt: NOW,
    updatedAt: NOW,
    media: [] as ReturnType<typeof mediaRow>[],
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

describe('ListingDraftsService', () => {
  let prisma: {
    listingDraft: {
      findUnique: jest.Mock;
      findFirst: jest.Mock;
      create: jest.Mock;
      updateMany: jest.Mock;
      deleteMany: jest.Mock;
      findMany: jest.Mock;
    };
    listingDraftMedia: {
      create: jest.Mock;
      deleteMany: jest.Mock;
      findFirst: jest.Mock;
      updateMany: jest.Mock;
    };
    $transaction: jest.Mock;
  };
  let cloudinary: {
    uploadImage: jest.Mock;
    deleteImage: jest.Mock;
    isConfigured: jest.Mock;
  };
  let moderation: { screenImage: jest.Mock };
  let service: ListingDraftsService;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
    prisma = {
      listingDraft: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        create: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
        findMany: jest.fn().mockResolvedValue([]),
      },
      listingDraftMedia: {
        create: jest.fn(),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
        findFirst: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      $transaction: jest.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
    };
    cloudinary = {
      uploadImage: jest.fn(),
      deleteImage: jest.fn().mockResolvedValue(undefined),
      isConfigured: jest.fn().mockReturnValue(true),
    };
    moderation = {
      screenImage: jest.fn().mockResolvedValue({
        decision: 'APPROVE',
        confidence: 0.99,
        reasons: [],
      }),
    };
    service = new ListingDraftsService(
      prisma as never,
      cloudinary as never,
      moderation as never,
    );
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  // ─────────────────────────────── GET ─────────────────────────────────────

  it('GET returns { draft: null } when the seller has no draft', async () => {
    prisma.listingDraft.findUnique.mockResolvedValue(null);
    await expect(service.getMine('user-1')).resolves.toEqual({ draft: null });
    expect(prisma.listingDraft.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'user-1' } }),
    );
  });

  it('GET returns the draft with media grouped by kind, sorted by position, and never leaks publicId/owner ids', async () => {
    const first = mediaRow({ id: 'img-b', position: 1, createdAt: later(2000) });
    const second = mediaRow({ id: 'img-a', position: 0 });
    const proof = mediaRow({
      id: 'serial-1',
      kind: 'SERIAL_PROOF',
      url: 'https://res.cloudinary.com/demo/image/upload/v1/firearm-docs/u/s.jpg',
      publicId: 'gg/firearm-docs/u/s',
    });
    prisma.listingDraft.findUnique.mockResolvedValue(
      draftRow({ media: [first, second, proof] }),
    );

    const res = await service.getMine('user-1');

    expect(res.draft).toEqual({
      id: 'draft-1',
      payload: { title: 'My rifle' },
      step: 2,
      revision: 3,
      schemaVersion: 1,
      expiresAt: later(TTL),
      updatedAt: NOW,
      media: {
        LISTING_IMAGE: [
          { id: 'img-a', kind: 'LISTING_IMAGE', url: second.url, position: 0 },
          { id: 'img-b', kind: 'LISTING_IMAGE', url: first.url, position: 1 },
        ],
        SERIAL_PROOF: [
          {
            id: 'serial-1',
            kind: 'SERIAL_PROOF',
            url: proof.url,
            position: 0,
          },
        ],
        LICENCE_PROOF: [],
      },
    });
    expect(JSON.stringify(res)).not.toContain('publicId');
    expect(JSON.stringify(res)).not.toContain('userId');
  });

  it('GET hides an expired draft and purges it asset-first', async () => {
    const m1 = mediaRow({ id: 'm1', publicId: 'gg/one' });
    const m2 = mediaRow({ id: 'm2', publicId: 'gg/two' });
    prisma.listingDraft.findUnique.mockResolvedValue(
      draftRow({ expiresAt: NOW, media: [m1, m2] }),
    );

    await expect(service.getMine('user-1')).resolves.toEqual({ draft: null });

    expect(cloudinary.deleteImage.mock.calls.map((c) => c[0])).toEqual([
      'gg/one',
      'gg/two',
    ]);
    const lastDeleteOrder = Math.max(
      ...cloudinary.deleteImage.mock.invocationCallOrder,
    );
    expect(lastDeleteOrder).toBeLessThan(
      prisma.listingDraftMedia.deleteMany.mock.invocationCallOrder[0],
    );
    expect(lastDeleteOrder).toBeLessThan(
      prisma.listingDraft.deleteMany.mock.invocationCallOrder[0],
    );
    expect(prisma.listingDraftMedia.deleteMany).toHaveBeenCalledWith({
      where: { draftId: 'draft-1', userId: 'user-1' },
    });
    expect(prisma.listingDraft.deleteMany).toHaveBeenCalledWith({
      where: { id: 'draft-1', userId: 'user-1' },
    });
  });

  it('GET expired draft still returns null (no error) when the asset purge fails, keeping the rows', async () => {
    prisma.listingDraft.findUnique.mockResolvedValue(
      draftRow({ expiresAt: later(-1), media: [mediaRow()] }),
    );
    cloudinary.deleteImage.mockRejectedValue(new Error('cloudinary down'));

    await expect(service.getMine('user-1')).resolves.toEqual({ draft: null });
    expect(prisma.listingDraftMedia.deleteMany).not.toHaveBeenCalled();
    expect(prisma.listingDraft.deleteMany).not.toHaveBeenCalled();
  });

  // ─────────────────────────────── PUT ─────────────────────────────────────

  it('PUT creates a fresh draft (revision 1) with expiresAt = now + 5 days', async () => {
    prisma.listingDraft.findUnique.mockResolvedValue(null);
    prisma.listingDraft.create.mockResolvedValue(
      draftRow({
        payload: { title: 'New' },
        step: 1,
        revision: 1,
        media: [],
      }),
    );

    const res = await service.save('user-1', {
      payload: { title: 'New' },
      step: 1,
      schemaVersion: 1,
    });

    expect(prisma.listingDraft.create).toHaveBeenCalledWith({
      data: {
        userId: 'user-1',
        payload: { title: 'New' },
        step: 1,
        schemaVersion: 1,
        revision: 1,
        expiresAt: later(TTL),
      },
      include: { media: { orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] } },
    });
    expect(res.draft).toMatchObject({
      id: 'draft-1',
      payload: { title: 'New' },
      step: 1,
      revision: 1,
      schemaVersion: 1,
      expiresAt: later(TTL),
      media: { LISTING_IMAGE: [], SERIAL_PROOF: [], LICENCE_PROOF: [] },
    });
  });

  it('PUT updates an existing draft, increments revision and slides expiry 5 days', async () => {
    const existing = draftRow({ revision: 3, media: [mediaRow()] });
    const updated = draftRow({
      payload: { title: 'Updated' },
      step: 4,
      revision: 4,
      media: [mediaRow()],
    });
    prisma.listingDraft.findUnique.mockResolvedValue(existing);
    prisma.listingDraft.updateMany.mockResolvedValue({ count: 1 });
    prisma.listingDraft.findFirst.mockResolvedValue(updated);

    const res = await service.save('user-1', {
      payload: { title: 'Updated' },
      step: 4,
      schemaVersion: 1,
      expectedRevision: 3,
    });

    expect(prisma.listingDraft.updateMany).toHaveBeenCalledWith({
      where: { id: 'draft-1', userId: 'user-1', revision: 3 },
      data: {
        payload: { title: 'Updated' },
        step: 4,
        schemaVersion: 1,
        expiresAt: later(TTL),
        revision: { increment: 1 },
      },
    });
    expect(res.draft.revision).toBe(4);
    expect(res.draft.step).toBe(4);
    expect(res.draft.payload).toEqual({ title: 'Updated' });
  });

  it('PUT returns 409 DRAFT_CONFLICT when expectedRevision does not match', async () => {
    prisma.listingDraft.findUnique.mockResolvedValue(draftRow({ revision: 3 }));

    const err = await captureError(
      service.save('user-1', {
        payload: { title: 'Stale' },
        step: 2,
        schemaVersion: 1,
        expectedRevision: 2,
      }),
    );

    expect(err).toBeInstanceOf(ConflictException);
    expect((err as ConflictException).getStatus()).toBe(409);
    expect((err as ConflictException).getResponse()).toMatchObject({
      code: 'DRAFT_CONFLICT',
    });
    expect(prisma.listingDraft.updateMany).not.toHaveBeenCalled();
  });

  it('PUT returns 409 DRAFT_CONFLICT when a concurrent mutation wins the CAS race', async () => {
    const existing = draftRow({ revision: 3 });
    prisma.listingDraft.findUnique
      .mockResolvedValueOnce(existing)
      .mockResolvedValueOnce(draftRow({ revision: 4 }));
    prisma.listingDraft.updateMany.mockResolvedValue({ count: 0 });

    const err = await captureError(
      service.save('user-1', {
        payload: { title: 'Race' },
        step: 2,
        schemaVersion: 1,
        expectedRevision: 3,
      }),
    );

    expect(err).toBeInstanceOf(ConflictException);
    expect((err as ConflictException).getResponse()).toMatchObject({
      code: 'DRAFT_CONFLICT',
    });
  });

  it('PUT with expectedRevision on a missing draft returns 410 DRAFT_EXPIRED', async () => {
    prisma.listingDraft.findUnique.mockResolvedValue(null);

    const err = await captureError(
      service.save('user-1', {
        payload: { title: 'Gone' },
        step: 2,
        schemaVersion: 1,
        expectedRevision: 7,
      }),
    );

    expect(err).toBeInstanceOf(GoneException);
    expect((err as GoneException).getStatus()).toBe(410);
    expect((err as GoneException).getResponse()).toMatchObject({
      code: 'DRAFT_EXPIRED',
    });
    expect(prisma.listingDraft.create).not.toHaveBeenCalled();
  });

  it('PUT with expectedRevision on an expired draft returns 410 and best-effort purges it', async () => {
    const expired = draftRow({ expiresAt: later(-1), media: [mediaRow()] });
    prisma.listingDraft.findUnique.mockResolvedValue(expired);

    const err = await captureError(
      service.save('user-1', {
        payload: { title: 'Too late' },
        step: 2,
        schemaVersion: 1,
        expectedRevision: 3,
      }),
    );

    expect(err).toBeInstanceOf(GoneException);
    expect((err as GoneException).getResponse()).toMatchObject({
      code: 'DRAFT_EXPIRED',
    });
    expect(cloudinary.deleteImage).toHaveBeenCalledWith('gg/listings/a');
    expect(prisma.listingDraft.deleteMany).toHaveBeenCalled();
    expect(prisma.listingDraft.create).not.toHaveBeenCalled();
  });

  it('PUT with expectedRevision on an expired draft still returns 410 when the purge fails, keeping the rows', async () => {
    prisma.listingDraft.findUnique.mockResolvedValue(
      draftRow({ expiresAt: later(-1), media: [mediaRow()] }),
    );
    cloudinary.deleteImage.mockRejectedValue(new Error('cloudinary down'));

    const err = await captureError(
      service.save('user-1', {
        payload: { title: 'Too late' },
        step: 2,
        schemaVersion: 1,
        expectedRevision: 3,
      }),
    );

    expect(err).toBeInstanceOf(GoneException);
    expect((err as GoneException).getResponse()).toMatchObject({
      code: 'DRAFT_EXPIRED',
    });
    expect(prisma.listingDraftMedia.deleteMany).not.toHaveBeenCalled();
    expect(prisma.listingDraft.deleteMany).not.toHaveBeenCalled();
  });

  it('PUT without expectedRevision on an expired draft purges it asset-first and creates a fresh revision-1 draft', async () => {
    const expired = draftRow({ expiresAt: later(-1), media: [mediaRow()] });
    prisma.listingDraft.findUnique.mockResolvedValue(expired);
    prisma.listingDraft.create.mockResolvedValue(
      draftRow({
        id: 'draft-2',
        payload: { title: 'Fresh' },
        step: 1,
        revision: 1,
        media: [],
      }),
    );

    const res = await service.save('user-1', {
      payload: { title: 'Fresh' },
      step: 1,
      schemaVersion: 1,
      expectedRevision: null,
    });

    expect(cloudinary.deleteImage).toHaveBeenCalledWith('gg/listings/a');
    expect(prisma.listingDraftMedia.deleteMany).toHaveBeenCalledWith({
      where: { draftId: 'draft-1', userId: 'user-1' },
    });
    expect(prisma.listingDraft.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: 'user-1',
          step: 1,
          revision: 1,
          expiresAt: later(TTL),
        }),
      }),
    );
    expect(res.draft.id).toBe('draft-2');
    expect(res.draft.revision).toBe(1);
  });

  it('PUT on an expired draft with no expectation returns 503 (and keeps rows) when asset purge fails', async () => {
    prisma.listingDraft.findUnique.mockResolvedValue(
      draftRow({ expiresAt: later(-1), media: [mediaRow()] }),
    );
    cloudinary.deleteImage.mockRejectedValue(new Error('cloudinary down'));

    const err = await captureError(
      service.save('user-1', {
        payload: { title: 'Fresh' },
        step: 1,
        schemaVersion: 1,
      }),
    );

    expect(err).toBeInstanceOf(ServiceUnavailableException);
    expect((err as ServiceUnavailableException).getStatus()).toBe(503);
    expect(prisma.listingDraft.create).not.toHaveBeenCalled();
    expect(prisma.listingDraft.deleteMany).not.toHaveBeenCalled();
  });

  it('5-day sliding boundary: valid at expiresAt - 1ms and refreshes expiry + revision', async () => {
    const almostExpired = draftRow({
      expiresAt: later(1),
      revision: 3,
      media: [mediaRow()],
    });
    prisma.listingDraft.findUnique.mockResolvedValue(almostExpired);
    prisma.listingDraft.updateMany.mockResolvedValue({ count: 1 });
    prisma.listingDraft.findFirst.mockResolvedValue(
      draftRow({ revision: 4, expiresAt: later(TTL), step: 3 }),
    );

    const res = await service.save('user-1', {
      payload: { title: 'Still here' },
      step: 3,
      schemaVersion: 1,
      expectedRevision: 3,
    });

    expect(prisma.listingDraft.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          expiresAt: later(TTL),
          revision: { increment: 1 },
        }),
      }),
    );
    expect(res.draft.expiresAt).toEqual(later(TTL));
    expect(res.draft.revision).toBe(4);
  });

  it('5-day sliding boundary: expiresAt === now is expired (410 with expectedRevision)', async () => {
    prisma.listingDraft.findUnique.mockResolvedValue(
      draftRow({ expiresAt: NOW, revision: 3, media: [] }),
    );

    const err = await captureError(
      service.save('user-1', {
        payload: { title: 'Expired at the boundary' },
        step: 2,
        schemaVersion: 1,
        expectedRevision: 3,
      }),
    );

    expect(err).toBeInstanceOf(GoneException);
    expect(prisma.listingDraft.updateMany).not.toHaveBeenCalled();
  });

  it('PUT validates payload structure, size, base64/data URLs and schemaVersion', async () => {
    prisma.listingDraft.findUnique.mockResolvedValue(null);

    // Unknown schemaVersion is rejected before any DB write.
    const badVersion = await captureError(
      service.save('user-1', {
        payload: { title: 'x' },
        step: 1,
        schemaVersion: 2,
      }),
    );
    expect(badVersion).toBeInstanceOf(BadRequestException);
    expect(prisma.listingDraft.create).not.toHaveBeenCalled();

    // > 64 KB
    const huge = await captureError(
      service.save('user-1', {
        payload: { description: 'word '.repeat(14 * 1024) },
        step: 1,
        schemaVersion: 1,
      }),
    );
    expect(huge).toBeInstanceOf(BadRequestException);

    // data: URL
    const dataUrl = await captureError(
      service.save('user-1', {
        payload: { photo: 'data:image/png;base64,AAAA' },
        step: 1,
        schemaVersion: 1,
      }),
    );
    expect(dataUrl).toBeInstanceOf(BadRequestException);

    // Long base64 blob without a data: prefix
    const base64 = await captureError(
      service.save('user-1', {
        payload: { blob: 'A'.repeat(1024) },
        step: 1,
        schemaVersion: 1,
      }),
    );
    expect(base64).toBeInstanceOf(BadRequestException);

    // prototype-polluting key
    const polluted = await captureError(
      service.save('user-1', {
        payload: JSON.parse('{"__proto__":{"admin":true}}'),
        step: 1,
        schemaVersion: 1,
      }),
    );
    expect(polluted).toBeInstanceOf(BadRequestException);
    expect(prisma.listingDraft.create).not.toHaveBeenCalled();
  });

  it('PUT accepts a payload of exactly 64 KB (bytes)', async () => {
    prisma.listingDraft.findUnique.mockResolvedValue(null);
    prisma.listingDraft.create.mockResolvedValue(draftRow({ revision: 1 }));
    // {"blob":"<payload>"} is 11 bytes of JSON overhead around the string.
    const overhead = Buffer.byteLength(JSON.stringify({ blob: '' }), 'utf8');
    // Natural-language text with spaces (long unbroken runs are treated as
    // base64 and refused).
    const payload = {
      blob: 'word '.repeat(Math.ceil((64 * 1024 - overhead) / 5)).slice(
        0,
        64 * 1024 - overhead,
      ),
    };
    expect(Buffer.byteLength(JSON.stringify(payload), 'utf8')).toBe(64 * 1024);

    await expect(
      service.save('user-1', { payload, step: 1, schemaVersion: 1 }),
    ).resolves.toHaveProperty('draft');
  });

  // ─────────────────────────── DELETE /me ──────────────────────────────────

  it('DELETE returns { discarded: false } when there is no draft', async () => {
    prisma.listingDraft.findUnique.mockResolvedValue(null);
    await expect(service.discard('user-1')).resolves.toEqual({
      discarded: false,
    });
    expect(cloudinary.deleteImage).not.toHaveBeenCalled();
  });

  it('DELETE deletes EVERY staged asset first, then media rows, then the draft row', async () => {
    const m1 = mediaRow({ id: 'm1', publicId: 'gg/one' });
    const m2 = mediaRow({ id: 'm2', publicId: 'gg/two', kind: 'SERIAL_PROOF' });
    prisma.listingDraft.findUnique.mockResolvedValue(
      draftRow({ media: [m1, m2] }),
    );

    await expect(service.discard('user-1')).resolves.toEqual({
      discarded: true,
    });

    expect(cloudinary.deleteImage.mock.calls.map((c) => c[0]).sort()).toEqual([
      'gg/one',
      'gg/two',
    ]);
    const lastDeleteOrder = Math.max(
      ...cloudinary.deleteImage.mock.invocationCallOrder,
    );
    const mediaDeleteOrder =
      prisma.listingDraftMedia.deleteMany.mock.invocationCallOrder[0];
    const draftDeleteOrder =
      prisma.listingDraft.deleteMany.mock.invocationCallOrder[0];
    expect(lastDeleteOrder).toBeLessThan(mediaDeleteOrder);
    expect(mediaDeleteOrder).toBeLessThan(draftDeleteOrder);
  });

  it('DELETE returns 503 and keeps ALL rows when any asset delete fails', async () => {
    const m1 = mediaRow({ id: 'm1', publicId: 'gg/one' });
    const m2 = mediaRow({ id: 'm2', publicId: 'gg/two' });
    prisma.listingDraft.findUnique.mockResolvedValue(
      draftRow({ media: [m1, m2] }),
    );
    cloudinary.deleteImage.mockImplementation(async (publicId: string) => {
      if (publicId === 'gg/two') throw new Error('cloudinary error');
    });

    const err = await captureError(service.discard('user-1'));

    expect(err).toBeInstanceOf(ServiceUnavailableException);
    expect((err as ServiceUnavailableException).getStatus()).toBe(503);
    expect((err as ServiceUnavailableException).getResponse()).toMatchObject({
      code: 'DRAFT_CLEANUP_FAILED',
    });
    // Both assets were attempted, but NO row was deleted.
    expect(cloudinary.deleteImage).toHaveBeenCalledTimes(2);
    expect(prisma.listingDraftMedia.deleteMany).not.toHaveBeenCalled();
    expect(prisma.listingDraft.deleteMany).not.toHaveBeenCalled();
  });

  it('DELETE refuses to drop rows when Cloudinary is not configured (assets would be orphaned)', async () => {
    prisma.listingDraft.findUnique.mockResolvedValue(
      draftRow({ media: [mediaRow()] }),
    );
    cloudinary.isConfigured.mockReturnValue(false);

    const err = await captureError(service.discard('user-1'));

    expect(err).toBeInstanceOf(ServiceUnavailableException);
    expect(cloudinary.deleteImage).not.toHaveBeenCalled();
    expect(prisma.listingDraft.deleteMany).not.toHaveBeenCalled();
  });

  // ──────────────────────────── Image staging ──────────────────────────────

  it('POST image (LISTING_IMAGE) runs moderation + upload, appends position, stores publicId and refreshes expiry ONLY (revision untouched)', async () => {
    const existing = mediaRow({ id: 'img-1', position: 0 });
    prisma.listingDraft.findUnique.mockResolvedValue(
      draftRow({ media: [existing] }),
    );
    cloudinary.uploadImage.mockResolvedValue({
      url: 'https://res.cloudinary.com/demo/image/upload/v1/listings/new.jpg',
      publicId: 'gg/listings/new',
    });
    prisma.listingDraftMedia.create.mockImplementation(
      async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'img-2',
        createdAt: NOW,
        ...data,
      }),
    );

    const res = await service.uploadImage('user-1', makeFile(), undefined);

    expect(moderation.screenImage).toHaveBeenCalledWith(
      'image/jpeg',
      makeFile().buffer.toString('base64'),
    );
    expect(cloudinary.uploadImage).toHaveBeenCalledWith(
      expect.any(Buffer),
      'listings',
    );
    expect(prisma.listingDraftMedia.create).toHaveBeenCalledWith({
      data: {
        draftId: 'draft-1',
        userId: 'user-1',
        kind: 'LISTING_IMAGE',
        url: 'https://res.cloudinary.com/demo/image/upload/v1/listings/new.jpg',
        publicId: 'gg/listings/new',
        position: 1,
      },
    });
    expect(prisma.listingDraft.updateMany).toHaveBeenCalledWith({
      where: { id: 'draft-1', userId: 'user-1', expiresAt: { gt: NOW } },
      // Media staging must not increment revision: the form's next autosave
      // still holds the revision from the last PUT /drafts/me.
      data: { expiresAt: later(TTL) },
    });
    expect(prisma.listingDraft.updateMany).not.toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ revision: expect.anything() }),
      }),
    );
    expect(res).toEqual({
      id: 'img-2',
      kind: 'LISTING_IMAGE',
      url: 'https://res.cloudinary.com/demo/image/upload/v1/listings/new.jpg',
      position: 1,
    });
  });

  it('a media operation does not invalidate the revision held for the next autosave (PUT succeeds with the pre-upload revision)', async () => {
    const existing = mediaRow({ id: 'img-1', position: 0 });
    prisma.listingDraft.findUnique.mockResolvedValue(
      draftRow({ revision: 3, media: [existing] }),
    );
    cloudinary.uploadImage.mockResolvedValue({
      url: 'https://res.cloudinary.com/demo/image/upload/v1/listings/new.jpg',
      publicId: 'gg/listings/new',
    });
    prisma.listingDraftMedia.create.mockImplementation(
      async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'img-2',
        createdAt: NOW,
        ...data,
      }),
    );

    await service.uploadImage('user-1', makeFile());
    // Upload refreshed expiry only — no revision increment.
    expect(prisma.listingDraft.updateMany).toHaveBeenCalledWith({
      where: { id: 'draft-1', userId: 'user-1', expiresAt: { gt: NOW } },
      data: { expiresAt: later(TTL) },
    });

    // The form still holds revision 3 from its last GET/PUT; its next
    // autosave must NOT get DRAFT_CONFLICT and must return the new revision.
    prisma.listingDraft.updateMany.mockClear();
    prisma.listingDraft.findUnique.mockResolvedValue(
      draftRow({ revision: 3, media: [existing, mediaRow({ id: 'img-2', position: 1 })] }),
    );
    prisma.listingDraft.updateMany.mockResolvedValue({ count: 1 });
    prisma.listingDraft.findFirst.mockResolvedValue(
      draftRow({ revision: 4, step: 3, payload: { title: 'After photo' } }),
    );

    const res = await service.save('user-1', {
      payload: { title: 'After photo' },
      step: 3,
      schemaVersion: 1,
      expectedRevision: 3,
    });

    expect(prisma.listingDraft.updateMany).toHaveBeenCalledWith({
      where: { id: 'draft-1', userId: 'user-1', revision: 3 },
      data: expect.objectContaining({ revision: { increment: 1 } }),
    });
    expect(res.draft.revision).toBe(4);
  });

  it('POST image rejects a moderation REJECT without uploading or writing anything', async () => {
    prisma.listingDraft.findUnique.mockResolvedValue(draftRow());
    moderation.screenImage.mockResolvedValue({
      decision: 'REJECT',
      confidence: 0.99,
      reasons: ['contact-details'],
      publicReason: 'That photo is not allowed.',
    });

    const err = await captureError(
      service.uploadImage('user-1', makeFile(), 'LISTING_IMAGE'),
    );

    expect(err).toBeInstanceOf(BadRequestException);
    expect(cloudinary.uploadImage).not.toHaveBeenCalled();
    expect(prisma.listingDraftMedia.create).not.toHaveBeenCalled();
  });

  it('POST proof (SERIAL_PROOF) uses the firearm-docs folder without listing-photo moderation and stores position 0', async () => {
    prisma.listingDraft.findUnique.mockResolvedValue(draftRow({ media: [] }));
    cloudinary.uploadImage.mockResolvedValue({
      url: 'https://res.cloudinary.com/demo/image/upload/v1/firearm-docs/user-1/s.jpg',
      publicId: 'gg/firearm-docs/user-1/s',
    });
    prisma.listingDraftMedia.create.mockImplementation(
      async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'serial-1',
        createdAt: NOW,
        ...data,
      }),
    );

    const res = await service.uploadImage('user-1', makeFile(), 'SERIAL_PROOF');

    expect(moderation.screenImage).not.toHaveBeenCalled();
    expect(cloudinary.uploadImage).toHaveBeenCalledWith(
      makeFile().buffer,
      'firearm-docs/user-1',
    );
    expect(prisma.listingDraftMedia.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        kind: 'SERIAL_PROOF',
        position: 0,
        userId: 'user-1',
        draftId: 'draft-1',
      }),
    });
    expect(res).toMatchObject({
      id: 'serial-1',
      kind: 'SERIAL_PROOF',
      position: 0,
    });
  });

  it('POST a second proof of the same kind returns 409 DRAFT_PROOF_EXISTS (no upload)', async () => {
    prisma.listingDraft.findUnique.mockResolvedValue(
      draftRow({ media: [mediaRow({ kind: 'LICENCE_PROOF' })] }),
    );

    const err = await captureError(
      service.uploadImage('user-1', makeFile(), 'LICENCE_PROOF'),
    );

    expect(err).toBeInstanceOf(ConflictException);
    expect((err as ConflictException).getStatus()).toBe(409);
    expect((err as ConflictException).getResponse()).toMatchObject({
      code: 'DRAFT_PROOF_EXISTS',
    });
    expect(cloudinary.uploadImage).not.toHaveBeenCalled();
    expect(prisma.listingDraftMedia.create).not.toHaveBeenCalled();
  });

  it('POST image requires an existing, non-expired draft (404 / 410)', async () => {
    prisma.listingDraft.findUnique.mockResolvedValue(null);
    const missing = await captureError(service.uploadImage('user-1', makeFile()));
    expect(missing).toBeInstanceOf(NotFoundException);

    prisma.listingDraft.findUnique.mockResolvedValue(
      draftRow({ expiresAt: later(-1), media: [mediaRow()] }),
    );
    const expired = await captureError(
      service.uploadImage('user-1', makeFile()),
    );
    expect(expired).toBeInstanceOf(GoneException);
    expect((expired as GoneException).getResponse()).toMatchObject({
      code: 'DRAFT_EXPIRED',
    });
    // Expired draft is purged best-effort before the 410.
    expect(cloudinary.deleteImage).toHaveBeenCalledWith('gg/listings/a');
    expect(cloudinary.uploadImage).not.toHaveBeenCalled();
  });

  it('POST image deletes the just-uploaded asset if the DB write fails', async () => {
    prisma.listingDraft.findUnique.mockResolvedValue(draftRow());
    cloudinary.uploadImage.mockResolvedValue({
      url: 'https://res.cloudinary.com/demo/image/upload/v1/listings/x.jpg',
      publicId: 'gg/listings/x',
    });
    prisma.listingDraftMedia.create.mockRejectedValue(new Error('db down'));

    const err = await captureError(service.uploadImage('user-1', makeFile()));

    expect(err).toBeInstanceOf(Error);
    expect(cloudinary.deleteImage).toHaveBeenCalledWith('gg/listings/x');
  });

  it('POST image rejects non-image and oversized files', async () => {
    prisma.listingDraft.findUnique.mockResolvedValue(draftRow());

    const badMime = await captureError(
      service.uploadImage('user-1', makeFile({ mimetype: 'application/pdf' })),
    );
    expect(badMime).toBeInstanceOf(BadRequestException);

    const tooBig = await captureError(
      service.uploadImage(
        'user-1',
        makeFile({ size: 8 * 1024 * 1024 + 1 }),
      ),
    );
    expect(tooBig).toBeInstanceOf(BadRequestException);

    expect(cloudinary.uploadImage).not.toHaveBeenCalled();
  });

  // ─────────────────────────── Delete one image ────────────────────────────

  it('DELETE image deletes the Cloudinary asset FIRST, then the row, and refreshes expiry ONLY (revision untouched)', async () => {
    const media = mediaRow({ publicId: 'gg/listings/a' });
    prisma.listingDraftMedia.findFirst.mockResolvedValue({
      ...media,
      draft: draftRow(),
    });

    await expect(
      service.deleteImage('user-1', 'media-1'),
    ).resolves.toBeUndefined();

    expect(prisma.listingDraftMedia.findFirst).toHaveBeenCalledWith({
      where: { id: 'media-1', userId: 'user-1' },
      include: { draft: true },
    });
    expect(cloudinary.deleteImage).toHaveBeenCalledWith('gg/listings/a');
    expect(
      cloudinary.deleteImage.mock.invocationCallOrder[0],
    ).toBeLessThan(
      prisma.listingDraftMedia.deleteMany.mock.invocationCallOrder[0],
    );
    expect(prisma.listingDraftMedia.deleteMany).toHaveBeenCalledWith({
      where: { id: 'media-1', userId: 'user-1', draftId: 'draft-1' },
    });
    expect(prisma.listingDraft.updateMany).toHaveBeenCalledWith({
      where: { id: 'draft-1', userId: 'user-1', expiresAt: { gt: NOW } },
      data: { expiresAt: later(TTL) },
    });
  });

  it('DELETE image returns 503 and keeps the row when the Cloudinary delete fails', async () => {
    prisma.listingDraftMedia.findFirst.mockResolvedValue({
      ...mediaRow(),
      draft: draftRow(),
    });
    cloudinary.deleteImage.mockRejectedValue(new Error('cloudinary error'));

    const err = await captureError(service.deleteImage('user-1', 'media-1'));

    expect(err).toBeInstanceOf(ServiceUnavailableException);
    expect(prisma.listingDraftMedia.deleteMany).not.toHaveBeenCalled();
    expect(prisma.listingDraft.updateMany).not.toHaveBeenCalled();
  });

  it('DELETE image cannot see another member’s media (404, no Cloudinary call)', async () => {
    prisma.listingDraftMedia.findFirst.mockResolvedValue(null);

    const err = await captureError(service.deleteImage('user-2', 'media-1'));

    expect(err).toBeInstanceOf(NotFoundException);
    expect(prisma.listingDraftMedia.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'media-1', userId: 'user-2' },
      }),
    );
    expect(cloudinary.deleteImage).not.toHaveBeenCalled();
  });

  it('DELETE image on an expired draft returns 410 and best-effort purges', async () => {
    prisma.listingDraftMedia.findFirst.mockResolvedValue({
      ...mediaRow(),
      draft: draftRow({ expiresAt: later(-1) }),
    });
    prisma.listingDraft.findUnique.mockResolvedValue(
      draftRow({ expiresAt: later(-1), media: [mediaRow()] }),
    );

    const err = await captureError(service.deleteImage('user-1', 'media-1'));

    expect(err).toBeInstanceOf(GoneException);
    expect(cloudinary.deleteImage).toHaveBeenCalledWith('gg/listings/a');
    expect(prisma.listingDraftMedia.deleteMany).toHaveBeenCalledWith({
      where: { draftId: 'draft-1', userId: 'user-1' },
    });
  });

  // ───────────────────────────── Reorder ───────────────────────────────────

  it('PUT order assigns dense positions 0..n-1 for the full id set and refreshes expiry ONLY (revision untouched)', async () => {
    const m1 = mediaRow({ id: 'm1', position: 0 });
    const m2 = mediaRow({ id: 'm2', position: 1 });
    const proof = mediaRow({ id: 'p1', kind: 'SERIAL_PROOF', position: 0 });
    prisma.listingDraft.findUnique.mockResolvedValue(
      draftRow({ media: [m1, m2, proof] }),
    );

    const res = await service.reorder('user-1', {
      kind: 'LISTING_IMAGE',
      ids: ['m2', 'm1'],
    });

    expect(prisma.listingDraftMedia.updateMany).toHaveBeenCalledTimes(2);
    expect(prisma.listingDraftMedia.updateMany).toHaveBeenNthCalledWith(1, {
      where: {
        id: 'm2',
        userId: 'user-1',
        draftId: 'draft-1',
        kind: 'LISTING_IMAGE',
      },
      data: { position: 0 },
    });
    expect(prisma.listingDraftMedia.updateMany).toHaveBeenNthCalledWith(2, {
      where: {
        id: 'm1',
        userId: 'user-1',
        draftId: 'draft-1',
        kind: 'LISTING_IMAGE',
      },
      data: { position: 1 },
    });
    expect(prisma.listingDraft.updateMany).toHaveBeenCalledWith({
      where: { id: 'draft-1', userId: 'user-1', expiresAt: { gt: NOW } },
      data: { expiresAt: later(TTL) },
    });
    expect(res).toEqual([
      { id: 'm2', kind: 'LISTING_IMAGE', url: m2.url, position: 0 },
      { id: 'm1', kind: 'LISTING_IMAGE', url: m1.url, position: 1 },
    ]);
  });

  it('PUT order rejects partial lists, duplicates, foreign ids, or the wrong kind', async () => {
    const m1 = mediaRow({ id: 'm1', position: 0 });
    const m2 = mediaRow({ id: 'm2', position: 1 });
    const proof = mediaRow({ id: 'p1', kind: 'LICENCE_PROOF', position: 0 });
    prisma.listingDraft.findUnique.mockResolvedValue(
      draftRow({ media: [m1, m2, proof] }),
    );

    const partial = await captureError(
      service.reorder('user-1', { kind: 'LISTING_IMAGE', ids: ['m1'] }),
    );
    expect(partial).toBeInstanceOf(BadRequestException);

    const duplicate = await captureError(
      service.reorder('user-1', {
        kind: 'LISTING_IMAGE',
        ids: ['m1', 'm1'],
      }),
    );
    expect(duplicate).toBeInstanceOf(BadRequestException);

    const foreign = await captureError(
      service.reorder('user-1', {
        kind: 'LISTING_IMAGE',
        ids: ['m1', 'someone-elses-media'],
      }),
    );
    expect(foreign).toBeInstanceOf(BadRequestException);

    const wrongKind = await captureError(
      service.reorder('user-1', { kind: 'LISTING_IMAGE', ids: ['m1', 'p1'] }),
    );
    expect(wrongKind).toBeInstanceOf(BadRequestException);

    expect(prisma.listingDraftMedia.updateMany).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('PUT order requires an existing, non-expired draft (404 / 410)', async () => {
    prisma.listingDraft.findUnique.mockResolvedValue(null);
    const missing = await captureError(
      service.reorder('user-1', { kind: 'LISTING_IMAGE', ids: [] }),
    );
    expect(missing).toBeInstanceOf(NotFoundException);

    prisma.listingDraft.findUnique.mockResolvedValue(
      draftRow({ expiresAt: later(-1), media: [] }),
    );
    const expired = await captureError(
      service.reorder('user-1', { kind: 'LISTING_IMAGE', ids: [] }),
    );
    expect(expired).toBeInstanceOf(GoneException);
  });

  // ───────────────────────────── Cleanup ───────────────────────────────────

  it('cleanupExpired deletes assets first for each expired draft, then rows, and reports counts', async () => {
    const d1 = draftRow({ id: 'd1', media: [mediaRow({ draftId: 'd1', publicId: 'gg/d1' })] });
    const d2 = draftRow({ id: 'd2', userId: 'user-2', media: [] });
    prisma.listingDraft.findMany.mockResolvedValue([d1, d2]);

    const res = await service.cleanupExpired(NOW);

    expect(prisma.listingDraft.findMany).toHaveBeenCalledWith({
      where: { expiresAt: { lte: NOW } },
      include: { media: true },
      orderBy: { expiresAt: 'asc' },
      take: 200,
    });
    expect(res).toEqual({
      scanned: 2,
      cleaned: 2,
      failed: 0,
      failedDraftIds: [],
    });
    expect(cloudinary.deleteImage).toHaveBeenCalledWith('gg/d1');
    expect(cloudinary.deleteImage).toHaveBeenCalledTimes(1);
    expect(
      cloudinary.deleteImage.mock.invocationCallOrder[0],
    ).toBeLessThan(
      prisma.listingDraftMedia.deleteMany.mock.invocationCallOrder[0],
    );
    expect(prisma.listingDraft.deleteMany).toHaveBeenCalledWith({
      where: { id: 'd1', userId: 'user-1' },
    });
    expect(prisma.listingDraft.deleteMany).toHaveBeenCalledWith({
      where: { id: 'd2', userId: 'user-2' },
    });
  });

  it('cleanupExpired keeps ALL rows for a draft whose asset delete fails, continues, and retries next sweep', async () => {
    const d1 = draftRow({ id: 'd1', media: [mediaRow({ draftId: 'd1', publicId: 'gg/bad' })] });
    const d2 = draftRow({ id: 'd2', userId: 'user-2', media: [mediaRow({ draftId: 'd2', userId: 'user-2', publicId: 'gg/good' })] });
    prisma.listingDraft.findMany.mockResolvedValue([d1, d2]);
    cloudinary.deleteImage.mockImplementation(async (publicId: string) => {
      if (publicId === 'gg/bad') throw new Error('cloudinary error');
    });

    const res = await service.cleanupExpired(NOW);

    expect(res).toEqual({
      scanned: 2,
      cleaned: 1,
      failed: 1,
      failedDraftIds: ['d1'],
    });
    expect(prisma.listingDraftMedia.deleteMany).not.toHaveBeenCalledWith({
      where: { draftId: 'd1', userId: 'user-1' },
    });
    expect(prisma.listingDraft.deleteMany).not.toHaveBeenCalledWith({
      where: { id: 'd1', userId: 'user-1' },
    });
    expect(prisma.listingDraftMedia.deleteMany).toHaveBeenCalledWith({
      where: { draftId: 'd2', userId: 'user-2' },
    });
    expect(prisma.listingDraft.deleteMany).toHaveBeenCalledWith({
      where: { id: 'd2', userId: 'user-2' },
    });
  });

  it('cleanupExpired treats unconfigured Cloudinary as a failed asset delete (rows kept)', async () => {
    prisma.listingDraft.findMany.mockResolvedValue([
      draftRow({ id: 'd1', media: [mediaRow({ draftId: 'd1' })] }),
    ]);
    cloudinary.isConfigured.mockReturnValue(false);

    const res = await service.cleanupExpired(NOW);

    expect(res).toEqual({
      scanned: 1,
      cleaned: 0,
      failed: 1,
      failedDraftIds: ['d1'],
    });
    expect(cloudinary.deleteImage).not.toHaveBeenCalled();
    expect(prisma.listingDraft.deleteMany).not.toHaveBeenCalled();
  });

  it('cleanupExpired is a no-op when nothing has expired', async () => {
    prisma.listingDraft.findMany.mockResolvedValue([]);
    await expect(service.cleanupExpired(NOW)).resolves.toEqual({
      scanned: 0,
      cleaned: 0,
      failed: 0,
      failedDraftIds: [],
    });
    expect(cloudinary.deleteImage).not.toHaveBeenCalled();
  });
});
