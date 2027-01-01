import { BadRequestException } from '@nestjs/common';
import {
  ListingDraft,
  ListingDraftMedia,
  ListingDraftMediaKind,
} from '@prisma/client';
import type { CreateListingDto } from './dto/create-listing.dto';

/**
 * Sell-form server draft — shared constants, payload validation, view
 * projection and the publish-time resolver.
 *
 * The draft is the server-side replacement for the old localStorage mirror:
 * one expiring draft per seller (ListingDraft, userId @unique) plus staged
 * Cloudinary media rows (ListingDraftMedia). Everything a seller types or
 * picks stays on the server and is deleted after 5 idle days, assets first.
 */

export const DRAFT_SCHEMA_VERSION = 1;
export const DRAFT_TTL_MS = 5 * 24 * 60 * 60 * 1000; // 5 days, sliding
export const DRAFT_PAYLOAD_MAX_BYTES = 64 * 1024;
export const MAX_LISTING_IMAGES = 10;

// Error codes the frontend branches on.
export const DRAFT_CONFLICT_CODE = 'DRAFT_CONFLICT';
export const DRAFT_EXPIRED_CODE = 'DRAFT_EXPIRED';
export const DRAFT_PROOF_EXISTS_CODE = 'DRAFT_PROOF_EXISTS';
export const DRAFT_CLEANUP_FAILED_CODE = 'DRAFT_CLEANUP_FAILED';

// Payload safety limits. A sell-form snapshot is a few hundred short
// strings/numbers; these caps are far above any real form while stopping a
// crafted payload from being used as storage or a parser bomb.
const PAYLOAD_MAX_DEPTH = 8;
const PAYLOAD_MAX_NODES = 4000;
const PAYLOAD_MAX_KEY_LENGTH = 100;
const BASE64_BLOB_MIN_LENGTH = 512;

const DATA_URL_RE = /^\s*data:/i;
const BASE64_MARKER_RE = /;\s*base64\s*,/i;
const BASE64_CHARS_RE = /^[A-Za-z0-9+/=\r\n]+$/;

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export interface DraftMediaView {
  id: string;
  kind: ListingDraftMediaKind;
  url: string;
  position: number;
}

export type DraftMediaGroups = Record<ListingDraftMediaKind, DraftMediaView[]>;

export interface ListingDraftView {
  id: string;
  payload: ListingDraft['payload'];
  step: number;
  revision: number;
  schemaVersion: number;
  expiresAt: Date;
  updatedAt: Date;
  media: DraftMediaGroups;
}

export type ListingDraftWithMedia = ListingDraft & {
  media: ListingDraftMedia[];
};

/**
 * Validate that a value is safe, plain, serialisable JSON and fits in the
 * 64 KB draft cap.
 *
 * "Whitelisted" here means: the value must be a plain object tree built only
 * from string keys, finite numbers, booleans, null, arrays and plain objects.
 * Function/Date/Map/class instances, symbol keys, BigInt, `undefined` and
 * prototype-polluting keys are refused, and no string may carry a `data:`
 * URL, a `;base64,` marker or a long base64 blob — images must go through
 * the staged-media endpoints and live in Cloudinary, never in the draft row.
 */
export function validateDraftPayload(payload: unknown): Record<string, unknown> {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new BadRequestException('Draft payload must be a JSON object.');
  }
  const state = { nodes: 0 };
  assertSafeJsonValue(payload, 0, state);

  let serialised: string;
  try {
    serialised = JSON.stringify(payload);
  } catch {
    throw new BadRequestException(
      'Draft payload must be serialisable JSON (no circular references).',
    );
  }
  if (typeof serialised !== 'string') {
    throw new BadRequestException('Draft payload must be serialisable JSON.');
  }
  if (Buffer.byteLength(serialised, 'utf8') > DRAFT_PAYLOAD_MAX_BYTES) {
    throw new BadRequestException(
      'Draft payload is too large (maximum 64 KB). Remove some text and try again.',
    );
  }
  return payload as Record<string, unknown>;
}

function assertSafeJsonValue(
  value: unknown,
  depth: number,
  state: { nodes: number },
): void {
  state.nodes += 1;
  if (state.nodes > PAYLOAD_MAX_NODES) {
    throw new BadRequestException('Draft payload is too complex.');
  }
  if (depth > PAYLOAD_MAX_DEPTH) {
    throw new BadRequestException(
      'Draft payload is nested too deeply (maximum 8 levels).',
    );
  }
  if (value === null || typeof value === 'boolean') return;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new BadRequestException(
        'Draft payload numbers must be finite JSON numbers.',
      );
    }
    return;
  }
  if (typeof value === 'string') {
    assertNoEmbeddedImage(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) assertSafeJsonValue(item, depth + 1, state);
    return;
  }
  if (typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) {
      throw new BadRequestException(
        'Draft payload must contain only plain JSON objects.',
      );
    }
    for (const [key, child] of Object.entries(
      value as Record<string, unknown>,
    )) {
      if (FORBIDDEN_KEYS.has(key)) {
        throw new BadRequestException('Draft payload contains a forbidden key.');
      }
      if (key.length > PAYLOAD_MAX_KEY_LENGTH) {
        throw new BadRequestException('Draft payload contains an overlong key.');
      }
      assertSafeJsonValue(child, depth + 1, state);
    }
    return;
  }
  throw new BadRequestException(
    'Draft payload must contain only plain JSON values.',
  );
}

function assertNoEmbeddedImage(value: string): void {
  if (DATA_URL_RE.test(value) || BASE64_MARKER_RE.test(value)) {
    throw new BadRequestException(
      'Draft payload must not contain data URLs or base64 images — stage photos separately.',
    );
  }
  const compact = value.replace(/\s+/g, '');
  if (
    compact.length >= BASE64_BLOB_MIN_LENGTH &&
    // Natural-language text has spaces/tabs; a base64 blob is one unbroken
    // run of base64 characters (allowing line breaks for wrapped payloads).
    !/[ \t]/.test(value) &&
    BASE64_CHARS_RE.test(compact)
  ) {
    throw new BadRequestException(
      'Draft payload must not contain embedded base64 data — stage photos separately.',
    );
  }
}

/** Normalise the upload `kind` (query/form, default LISTING_IMAGE). */
export function parseDraftMediaKind(raw: unknown): ListingDraftMediaKind {
  if (raw === undefined || raw === null || raw === '') {
    return ListingDraftMediaKind.LISTING_IMAGE;
  }
  const normalised = String(raw).trim().toUpperCase();
  if (
    normalised === ListingDraftMediaKind.LISTING_IMAGE ||
    normalised === ListingDraftMediaKind.SERIAL_PROOF ||
    normalised === ListingDraftMediaKind.LICENCE_PROOF
  ) {
    return normalised as ListingDraftMediaKind;
  }
  throw new BadRequestException(
    'Unknown staged photo kind. Use LISTING_IMAGE, SERIAL_PROOF or LICENCE_PROOF.',
  );
}

/** Public projection of one staged media row (never leaks publicId/draftId/userId). */
export function toDraftMediaView(
  media: Pick<ListingDraftMedia, 'id' | 'kind' | 'url' | 'position'>,
): DraftMediaView {
  return {
    id: media.id,
    kind: media.kind,
    url: media.url,
    position: media.position,
  };
}

function compareMedia(a: ListingDraftMedia, b: ListingDraftMedia): number {
  if (a.position !== b.position) return a.position - b.position;
  const at = a.createdAt?.getTime?.() ?? 0;
  const bt = b.createdAt?.getTime?.() ?? 0;
  if (at !== bt) return at - bt;
  return a.id.localeCompare(b.id);
}

/** Group a draft's media by kind, each group in position order. */
export function groupDraftMedia(
  media: ListingDraftMedia[],
): DraftMediaGroups {
  const groups: DraftMediaGroups = {
    [ListingDraftMediaKind.LISTING_IMAGE]: [],
    [ListingDraftMediaKind.SERIAL_PROOF]: [],
    [ListingDraftMediaKind.LICENCE_PROOF]: [],
  };
  for (const row of [...(media ?? [])].sort(compareMedia)) {
    const group = groups[row.kind];
    if (group) group.push(toDraftMediaView(row));
  }
  return groups;
}

/** The exact `{ draft: {...} }` shape the draft endpoints return. */
export function toListingDraftView(
  draft: ListingDraft,
  media: ListingDraftMedia[],
): ListingDraftView {
  return {
    id: draft.id,
    payload: draft.payload,
    step: draft.step,
    revision: draft.revision,
    schemaVersion: draft.schemaVersion,
    expiresAt: draft.expiresAt,
    updatedAt: draft.updatedAt,
    media: groupDraftMedia(media),
  };
}

/** A draft is expired at and after its expiresAt instant (sliding 5-day TTL). */
export function isDraftExpired(
  draft: Pick<ListingDraft, 'expiresAt'>,
  now: Date = new Date(),
): boolean {
  return draft.expiresAt.getTime() <= now.getTime();
}

export interface StagedDraftForPublish {
  draftId: string;
  revision: number;
  /** Every staged media id the publish consumes (images + referenced proofs). */
  mediaIds: string[];
  /** The draft's listing photos in the requested publish order. */
  images: ListingDraftMedia[];
  serialPhotoUrl?: string;
  licencePhotoUrl?: string;
}

/**
 * Publish-time resolver for a draft's staged media.
 *
 * The draft must be owned by the caller (checked by the caller's userId
 * query). Every id in the publish payload must name a media row of the right
 * kind on THIS draft, the image list must match `imageCount` exactly, and —
 * critically — every staged row on the draft must be referenced. That last
 * rule means a successful publish promotes 100% of the draft's media and the
 * draft row can be deleted without orphaning any Cloudinary asset.
 */
export function resolveStagedDraftForPublish(
  draft: ListingDraftWithMedia,
  dto: Pick<
    CreateListingDto,
    | 'imageCount'
    | 'stagedImageIds'
    | 'stagedSerialProofId'
    | 'stagedLicenceProofId'
  >,
): StagedDraftForPublish {
  const media = draft.media ?? [];
  const byId = new Map(media.map((row) => [row.id, row]));

  const imageIds = dto.stagedImageIds ?? [];
  if (!Array.isArray(imageIds)) {
    throw new BadRequestException('stagedImageIds must be an array of ids.');
  }
  if (new Set(imageIds).size !== imageIds.length) {
    throw new BadRequestException('stagedImageIds contains duplicate ids.');
  }
  if (imageIds.length !== dto.imageCount) {
    throw new BadRequestException(
      'stagedImageIds must list exactly imageCount staged photos.',
    );
  }
  const images = imageIds.map((id) => {
    const row = byId.get(id);
    if (!row || row.kind !== ListingDraftMediaKind.LISTING_IMAGE) {
      throw new BadRequestException(
        'One or more staged listing photos are not available on this draft. Reload the sell form and try again.',
      );
    }
    return row;
  });

  const proofFor = (
    id: string | undefined | null,
    kind: ListingDraftMediaKind,
    label: string,
  ): ListingDraftMedia | undefined => {
    if (id === undefined || id === null || id === '') return undefined;
    const row = byId.get(id);
    if (!row || row.kind !== kind) {
      throw new BadRequestException(
        `The staged ${label} is not available on this draft. Reload the sell form and try again.`,
      );
    }
    return row;
  };
  const serialProof = proofFor(
    dto.stagedSerialProofId,
    ListingDraftMediaKind.SERIAL_PROOF,
    'serial photo',
  );
  const licenceProof = proofFor(
    dto.stagedLicenceProofId,
    ListingDraftMediaKind.LICENCE_PROOF,
    'licence photo',
  );

  const referenced = new Set<string>(imageIds);
  if (serialProof) referenced.add(serialProof.id);
  if (licenceProof) referenced.add(licenceProof.id);
  if (media.some((row) => !referenced.has(row.id))) {
    throw new BadRequestException(
      'Every staged photo on this draft must be included when publishing. Remove unused photos first.',
    );
  }

  return {
    draftId: draft.id,
    revision: draft.revision,
    mediaIds: media.map((row) => row.id),
    images,
    serialPhotoUrl: serialProof?.url,
    licencePhotoUrl: licenceProof?.url,
  };
}
