// class-validator/class-transformer decorators need the metadata polyfill.
import 'reflect-metadata';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { BadRequestException } from '@nestjs/common';
import { SaveListingDraftDto, ReorderDraftMediaDto } from './dto/listing-draft.dto';
import {
  DRAFT_PAYLOAD_MAX_BYTES,
  DRAFT_SCHEMA_VERSION,
  DRAFT_TTL_MS,
  ListingDraftWithMedia,
  isDraftExpired,
  parseDraftMediaKind,
  resolveStagedDraftForPublish,
  toListingDraftView,
  validateDraftPayload,
} from './listing-drafts.util';

function errorsOf(cls: new () => object, value: Record<string, unknown>) {
  return validate(plainToInstance(cls, value) as object);
}

describe('SaveListingDraftDto', () => {
  const valid = {
    payload: { title: 'A valid title', step: 2 },
    step: 2,
    schemaVersion: DRAFT_SCHEMA_VERSION,
  };

  it('accepts a valid snapshot with no expectedRevision', async () => {
    expect(await errorsOf(SaveListingDraftDto, valid)).toHaveLength(0);
  });

  it('accepts expectedRevision numbers and null', async () => {
    expect(
      await errorsOf(SaveListingDraftDto, { ...valid, expectedRevision: 4 }),
    ).toHaveLength(0);
    expect(
      await errorsOf(SaveListingDraftDto, {
        ...valid,
        expectedRevision: null,
      }),
    ).toHaveLength(0);
  });

  it('requires a payload object (not an array, string or null)', async () => {
    for (const payload of [[], 'text', null, 4]) {
      const errs = await errorsOf(SaveListingDraftDto, { ...valid, payload });
      expect(errs.length).toBeGreaterThan(0);
      expect(errs[0].property).toBe('payload');
    }
  });

  it('only allows step 1..4', async () => {
    for (const step of [0, 5, 1.5, '2']) {
      const errs = await errorsOf(SaveListingDraftDto, { ...valid, step });
      expect(errs.length).toBeGreaterThan(0);
      expect(errs[0].property).toBe('step');
    }
    for (const step of [1, 2, 3, 4]) {
      expect(
        await errorsOf(SaveListingDraftDto, { ...valid, step }),
      ).toHaveLength(0);
    }
  });

  it('rejects unknown schemaVersion values', async () => {
    for (const schemaVersion of [0, 2, 99, '1']) {
      const errs = await errorsOf(SaveListingDraftDto, {
        ...valid,
        schemaVersion,
      });
      expect(errs.length).toBeGreaterThan(0);
      expect(errs[0].property).toBe('schemaVersion');
    }
  });

  it('rejects a non-integer or negative expectedRevision', async () => {
    for (const expectedRevision of [-1, 1.5, '3']) {
      const errs = await errorsOf(SaveListingDraftDto, {
        ...valid,
        expectedRevision,
      });
      expect(errs.length).toBeGreaterThan(0);
      expect(errs[0].property).toBe('expectedRevision');
    }
  });
});

describe('ReorderDraftMediaDto', () => {
  it('accepts a kind plus a list of unique ids', async () => {
    const errs = await errorsOf(ReorderDraftMediaDto, {
      kind: 'LISTING_IMAGE',
      ids: ['a', 'b'],
    });
    expect(errs).toHaveLength(0);
  });

  it('rejects an unknown kind, non-string ids and duplicate ids', async () => {
    const badKind = await errorsOf(ReorderDraftMediaDto, {
      kind: 'AVATAR',
      ids: [],
    });
    expect(badKind.some((e) => e.property === 'kind')).toBe(true);

    const badIds = await errorsOf(ReorderDraftMediaDto, {
      kind: 'LISTING_IMAGE',
      ids: [1, 2],
    });
    expect(badIds.some((e) => e.property === 'ids')).toBe(true);

    const dup = await errorsOf(ReorderDraftMediaDto, {
      kind: 'LISTING_IMAGE',
      ids: ['a', 'a'],
    });
    expect(dup.some((e) => e.property === 'ids')).toBe(true);
  });
});

describe('validateDraftPayload', () => {
  it('accepts plain nested JSON objects/arrays/primitives', () => {
    const payload = {
      title: 'A listing description with plenty of words and punctuation.',
      price: 1234500,
      bool: true,
      nullable: null,
      tags: ['a', 'b', 3],
      nested: { deep: { deeper: { ok: true } } },
    };
    expect(validateDraftPayload(payload)).toBe(payload);
  });

  it('rejects a non-object root', () => {
    for (const root of [null, [], 'text', 3, true]) {
      expect(() => validateDraftPayload(root)).toThrow(BadRequestException);
    }
  });

  it('rejects data: URLs, ;base64, markers and long unbroken base64 blobs anywhere', () => {
    expect(() =>
      validateDraftPayload({ photo: 'data:image/png;base64,AAAA' }),
    ).toThrow(BadRequestException);
    expect(() =>
      validateDraftPayload({ nested: { photo: 'DATA:text/plain,hi' } }),
    ).toThrow(BadRequestException);
    expect(() =>
      validateDraftPayload({ list: ['ok', 'x;base64,AAAA'] }),
    ).toThrow(BadRequestException);
    expect(() =>
      validateDraftPayload({ blob: 'A'.repeat(1024) }),
    ).toThrow(BadRequestException);
  });

  it('allows long natural-language text (spaces) and ordinary short strings', () => {
    expect(() =>
      validateDraftPayload({
        description: 'A normal listing description. '.repeat(500),
        url: 'https://example.com/not-a-data-url',
      }),
    ).not.toThrow();
  });

  it('rejects the 64 KB cap by UTF-8 byte length', () => {
    const overhead = Buffer.byteLength(JSON.stringify({ blob: '' }), 'utf8');
    const within = {
      blob: 'word '.repeat(Math.ceil((DRAFT_PAYLOAD_MAX_BYTES - overhead) / 5)).slice(
        0,
        DRAFT_PAYLOAD_MAX_BYTES - overhead,
      ),
    };
    expect(() => validateDraftPayload(within)).not.toThrow();

    const over = {
      blob: 'word '.repeat(Math.ceil((DRAFT_PAYLOAD_MAX_BYTES - overhead) / 5) + 2).slice(
        0,
        DRAFT_PAYLOAD_MAX_BYTES - overhead + 1,
      ),
    };
    expect(() => validateDraftPayload(over)).toThrow(BadRequestException);

    // Multi-byte characters count in BYTES, not JS string length.
    const multiByte = { blob: 'é'.repeat(40 * 1024) };
    expect(Buffer.byteLength(JSON.stringify(multiByte), 'utf8')).toBeGreaterThan(
      DRAFT_PAYLOAD_MAX_BYTES,
    );
    expect(() => validateDraftPayload(multiByte)).toThrow(BadRequestException);
  });

  it('rejects prototype-polluting keys, overlong keys, functions, non-finite numbers and deep nesting', () => {
    expect(() =>
      validateDraftPayload(JSON.parse('{"__proto__":{"polluted":true}}')),
    ).toThrow(BadRequestException);
    expect(() =>
      validateDraftPayload(JSON.parse('{"constructor":{"prototype":{}}}')),
    ).toThrow(BadRequestException);
    expect(() =>
      validateDraftPayload(JSON.parse('{"prototype":{}}')),
    ).toThrow(BadRequestException);
    expect(() =>
      validateDraftPayload({ ['k'.repeat(101)]: 'x' }),
    ).toThrow(BadRequestException);
    expect(() => validateDraftPayload({ fn: () => undefined })).toThrow(
      BadRequestException,
    );
    expect(() => validateDraftPayload({ n: Number.NaN })).toThrow(
      BadRequestException,
    );
    expect(() => validateDraftPayload({ n: Number.POSITIVE_INFINITY })).toThrow(
      BadRequestException,
    );
    expect(() => validateDraftPayload({ d: new Date() })).toThrow(
      BadRequestException,
    );

    let deep: Record<string, unknown> = { leaf: true };
    for (let i = 0; i < 12; i += 1) deep = { child: deep };
    expect(() => validateDraftPayload(deep)).toThrow(BadRequestException);
  });

  it('refuses a circular structure as non-serialisable', () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(() => validateDraftPayload(circular)).toThrow(BadRequestException);
  });
});

describe('parseDraftMediaKind', () => {
  it('defaults to LISTING_IMAGE and accepts the three kinds (case-insensitive)', () => {
    expect(parseDraftMediaKind(undefined)).toBe('LISTING_IMAGE');
    expect(parseDraftMediaKind(null)).toBe('LISTING_IMAGE');
    expect(parseDraftMediaKind('')).toBe('LISTING_IMAGE');
    expect(parseDraftMediaKind('LISTING_IMAGE')).toBe('LISTING_IMAGE');
    expect(parseDraftMediaKind('serial_proof')).toBe('SERIAL_PROOF');
    expect(parseDraftMediaKind(' Licence_Proof ')).toBe('LICENCE_PROOF');
  });

  it('rejects anything else', () => {
    expect(() => parseDraftMediaKind('AVATAR')).toThrow(BadRequestException);
    expect(() => parseDraftMediaKind('SERIAL')).toThrow(BadRequestException);
  });
});

describe('draft view + expiry helpers', () => {
  const now = new Date('2027-01-01T10:00:00.000Z');
  const baseDraft = {
    id: 'draft-1',
    userId: 'user-1',
    payload: { title: 'x' },
    step: 1,
    revision: 2,
    schemaVersion: 1,
    expiresAt: new Date(now.getTime() + DRAFT_TTL_MS),
    createdAt: now,
    updatedAt: now,
    media: [],
  } as unknown as ListingDraftWithMedia;

  it('treats the exact expiresAt instant as expired and 1ms before as live', () => {
    expect(isDraftExpired({ expiresAt: now }, now)).toBe(true);
    expect(isDraftExpired({ expiresAt: new Date(now.getTime() + 1) }, now)).toBe(
      false,
    );
    expect(baseDraft.expiresAt.getTime()).toBe(now.getTime() + 5 * 86400000);
  });

  it('groups media by kind and exposes only id/kind/url/position', () => {
    const view = toListingDraftView(baseDraft, [
        {
          id: 'p',
          draftId: 'draft-1',
          userId: 'user-1',
          kind: 'SERIAL_PROOF',
          url: 'https://example.com/p.jpg',
          publicId: 'secret/public-id',
          position: 0,
          createdAt: now,
        },
        {
          id: 'a',
          draftId: 'draft-1',
          userId: 'user-1',
          kind: 'LISTING_IMAGE',
          url: 'https://example.com/a.jpg',
          publicId: 'secret/public-id-2',
          position: 1,
          createdAt: now,
        },
        {
          id: 'b',
          draftId: 'draft-1',
          userId: 'user-1',
          kind: 'LISTING_IMAGE',
          url: 'https://example.com/b.jpg',
          publicId: 'secret/public-id-3',
          position: 0,
          createdAt: now,
        },
      ] as never);
    expect(view.media).toEqual({
      LISTING_IMAGE: [
        { id: 'b', kind: 'LISTING_IMAGE', url: 'https://example.com/b.jpg', position: 0 },
        { id: 'a', kind: 'LISTING_IMAGE', url: 'https://example.com/a.jpg', position: 1 },
      ],
      SERIAL_PROOF: [
        { id: 'p', kind: 'SERIAL_PROOF', url: 'https://example.com/p.jpg', position: 0 },
      ],
      LICENCE_PROOF: [],
    });
    expect(JSON.stringify(view)).not.toContain('publicId');
  });
});

describe('resolveStagedDraftForPublish', () => {
  const now = new Date('2027-01-01T10:00:00.000Z');
  function media(overrides: Record<string, unknown>) {
    return {
      id: 'm1',
      draftId: 'draft-1',
      userId: 'user-1',
      kind: 'LISTING_IMAGE',
      url: 'https://example.com/1.jpg',
      publicId: 'gg/1',
      position: 0,
      createdAt: now,
      ...overrides,
    };
  }
  const draft = {
    id: 'draft-1',
    userId: 'user-1',
    payload: {},
    step: 1,
    revision: 7,
    schemaVersion: 1,
    expiresAt: new Date(now.getTime() + DRAFT_TTL_MS),
    createdAt: now,
    updatedAt: now,
    media: [
      media({ id: 'i1', url: 'https://example.com/i1.jpg', position: 0 }),
      media({ id: 'i2', url: 'https://example.com/i2.jpg', position: 1 }),
      media({
        id: 's1',
        kind: 'SERIAL_PROOF',
        url: 'https://example.com/serial.jpg',
      }),
      media({
        id: 'l1',
        kind: 'LICENCE_PROOF',
        url: 'https://example.com/licence.jpg',
      }),
    ],
  } as unknown as ListingDraftWithMedia;

  it('returns image rows in the requested order and resolves proof URLs', () => {
    const staged = resolveStagedDraftForPublish(draft, {
      imageCount: 2,
      stagedImageIds: ['i2', 'i1'],
      stagedSerialProofId: 's1',
      stagedLicenceProofId: 'l1',
    } as never);
    expect(staged.images.map((m) => m.id)).toEqual(['i2', 'i1']);
    expect(staged.serialPhotoUrl).toBe('https://example.com/serial.jpg');
    expect(staged.licencePhotoUrl).toBe('https://example.com/licence.jpg');
    expect(staged.draftId).toBe('draft-1');
    expect(staged.revision).toBe(7);
  });

  it('rejects an image count mismatch', () => {
    expect(() =>
      resolveStagedDraftForPublish(draft, {
        imageCount: 1,
        stagedImageIds: ['i1'],
        stagedSerialProofId: 's1',
        stagedLicenceProofId: 'l1',
      } as never),
    ).toThrow(BadRequestException);
  });

  it('rejects duplicate, unknown or wrong-kind image ids', () => {
    const withProofAsImage = draft.media.filter((m) => m.id !== 'i2');
    expect(() =>
      resolveStagedDraftForPublish(draft, {
        imageCount: 2,
        stagedImageIds: ['i1', 'i1'],
        stagedSerialProofId: 's1',
        stagedLicenceProofId: 'l1',
      } as never),
    ).toThrow(BadRequestException);
    expect(() =>
      resolveStagedDraftForPublish(draft, {
        imageCount: 2,
        stagedImageIds: ['i1', 'nope'],
        stagedSerialProofId: 's1',
        stagedLicenceProofId: 'l1',
      } as never),
    ).toThrow(BadRequestException);
    expect(() =>
      resolveStagedDraftForPublish(
        { ...draft, media: withProofAsImage } as ListingDraftWithMedia,
        {
          imageCount: 2,
          stagedImageIds: ['i1', 's1'],
          stagedSerialProofId: 's1',
          stagedLicenceProofId: 'l1',
        } as never,
      ),
    ).toThrow(BadRequestException);
  });

  it('rejects a proof id of the wrong kind or unknown', () => {
    expect(() =>
      resolveStagedDraftForPublish(draft, {
        imageCount: 2,
        stagedImageIds: ['i1', 'i2'],
        stagedSerialProofId: 'l1',
        stagedLicenceProofId: 'l1',
      } as never),
    ).toThrow(BadRequestException);
    expect(() =>
      resolveStagedDraftForPublish(draft, {
        imageCount: 2,
        stagedImageIds: ['i1', 'i2'],
        stagedSerialProofId: 'missing',
        stagedLicenceProofId: 'l1',
      } as never),
    ).toThrow(BadRequestException);
  });

  it('requires every staged row to be referenced so no asset is orphaned on promotion', () => {
    // Images complete + licence referenced, but the serial proof is not.
    expect(() =>
      resolveStagedDraftForPublish(draft, {
        imageCount: 2,
        stagedImageIds: ['i1', 'i2'],
        stagedLicenceProofId: 'l1',
      } as never),
    ).toThrow(BadRequestException);

    // Proofs referenced, but a staged image is left out by using the same
    // count with a duplicate — already rejected; test an unused proof instead.
    const imageOnlyDraft = {
      ...draft,
      media: [draft.media[0], draft.media[1], draft.media[2]],
    } as ListingDraftWithMedia;
    expect(() =>
      resolveStagedDraftForPublish(imageOnlyDraft, {
        imageCount: 2,
        stagedImageIds: ['i1', 'i2'],
        stagedLicenceProofId: 'l1',
      } as never),
    ).toThrow(BadRequestException);
  });
});
