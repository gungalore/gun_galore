// Typed client for the Sell-form server draft API. Mirrors lib/valuation-api.ts:
// the bearer token is fetched by the caller (useAuth().getToken), reads are
// `no-store`, and errors carry the HTTP status plus the machine code the
// draft endpoints use for the branches that matter (409 conflict, 410 expired,
// 409 DRAFT_PROOF_EXISTS). No UI logic lives here.

import {
  SELL_DRAFT_SCHEMA_VERSION,
  normaliseDraftMedia,
  type SellDraftKind,
  type SellDraftMedia,
  type SellDraftMediaItem,
  type SellDraftPayload,
} from './sell-draft';

export class SellDraftApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code: string | null = null,
  ) {
    super(message);
    this.name = 'SellDraftApiError';
  }
}

export interface SellDraftServerDraft {
  id: string;
  payload: unknown;
  step: number;
  revision: number;
  schemaVersion: number;
  expiresAt: string;
  updatedAt: string;
  media: SellDraftMedia;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function url(apiUrl: string, path: string): string {
  return `${apiUrl.replace(/\/+$/, '')}${path}`;
}

async function toError(res: Response): Promise<SellDraftApiError> {
  const body = await res.json().catch(() => null);
  const record = isRecord(body) ? body : {};
  const rawMessage = record.message;
  const message = Array.isArray(rawMessage)
    ? rawMessage.join(', ')
    : typeof rawMessage === 'string'
      ? rawMessage
      : `Draft request failed (${res.status})`;
  const code = typeof record.code === 'string' ? record.code : null;
  return new SellDraftApiError(res.status, message, code);
}

 
function mediaItemFrom(raw: unknown, kind: SellDraftKind): SellDraftMediaItem | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== 'string' || !raw.id || typeof raw.url !== 'string' || !raw.url) {
    return null;
  }
  const position =
    typeof raw.position === 'number' && Number.isFinite(raw.position)
      ? raw.position
      : 0;
  return { id: raw.id, kind, url: raw.url, position };
}

/** Accept a bare array, `{ media: [...] }` or `{ media: { KIND: [...] } }`. */
function mediaListFrom(raw: unknown, kind: SellDraftKind): SellDraftMediaItem[] {
  let list: unknown = raw;
  if (isRecord(raw)) {
    if (Array.isArray(raw.media)) list = raw.media;
    else if (Array.isArray(raw[kind])) list = raw[kind];
    else if (isRecord(raw.media) && Array.isArray(raw.media[kind])) list = raw.media[kind];
    else if (typeof raw.id === 'string') list = [raw];
    else list = [];
  }
  if (!Array.isArray(list)) return [];
  return list
    .map((item) => mediaItemFrom(item, kind))
    .filter((item): item is SellDraftMediaItem => item !== null)
    .sort((a, b) => a.position - b.position);
}

function normaliseServerDraft(raw: unknown): SellDraftServerDraft {
  if (!isRecord(raw) || typeof raw.id !== 'string' || !raw.id) {
    throw new SellDraftApiError(500, 'The saved draft response was not understood.');
  }
  let payload: unknown = raw.payload;
  if (typeof payload === 'string') {
    try {
      payload = JSON.parse(payload);
    } catch {
      payload = null;
    }
  }
  return {
    id: raw.id,
    payload,
    step:
      typeof raw.step === 'number' && Number.isFinite(raw.step) ? raw.step : 1,
    revision:
      typeof raw.revision === 'number' && Number.isFinite(raw.revision)
        ? raw.revision
        : 1,
    schemaVersion:
      typeof raw.schemaVersion === 'number' && Number.isFinite(raw.schemaVersion)
        ? raw.schemaVersion
        : SELL_DRAFT_SCHEMA_VERSION,
    expiresAt: typeof raw.expiresAt === 'string' ? raw.expiresAt : '',
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
    media: normaliseDraftMedia(raw.media),
  };
}

/** Unwrap `{ draft }` when present; PUT returns the draft shape directly. */
function unwrapDraftBody(body: unknown): unknown {
  if (isRecord(body) && 'draft' in body) return body.draft;
  return body;
}

export async function fetchSellDraft(
  token: string,
  apiUrl: string,
  options: { signal?: AbortSignal } = {},
): Promise<SellDraftServerDraft | null> {
  const res = await fetch(url(apiUrl, '/listings/drafts/me'), {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
    signal: options.signal,
  });
  if (!res.ok) throw await toError(res);
  const body = await res.json().catch(() => null);
  const raw = unwrapDraftBody(body);
  if (raw == null) return null;
  return normaliseServerDraft(raw);
}

export async function putSellDraft(
  token: string,
  apiUrl: string,
  input: {
    payload: SellDraftPayload;
    step: number;
    expectedRevision?: number | null;
    keepalive?: boolean;
    signal?: AbortSignal;
  },
): Promise<SellDraftServerDraft> {
  const body: Record<string, unknown> = {
    payload: input.payload,
    step: input.step,
    schemaVersion: SELL_DRAFT_SCHEMA_VERSION,
  };
  // null means "I believe no draft exists yet"; a number means "update the
  // draft at this revision". Omitted only when the caller does not know
  // (currently never — GET settles before saves are allowed).
  if (input.expectedRevision !== undefined) {
    body.expectedRevision = input.expectedRevision;
  }
  const res = await fetch(url(apiUrl, '/listings/drafts/me'), {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
    cache: 'no-store',
    ...(input.keepalive ? { keepalive: true } : {}),
    ...(input.signal ? { signal: input.signal } : {}),
  });
  if (!res.ok) throw await toError(res);
  const raw = await res.json().catch(() => null);
  return normaliseServerDraft(unwrapDraftBody(raw));
}

/** Discard the draft. DELETE is 503 when staged-asset deletion failed. */
export async function discardSellDraft(
  token: string,
  apiUrl: string,
): Promise<void> {
  const res = await fetch(url(apiUrl, '/listings/drafts/me'), {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  if (!res.ok && res.status !== 404) throw await toError(res);
}

export async function uploadSellDraftImage(
  token: string,
  apiUrl: string,
  file: File,
  kind: SellDraftKind,
): Promise<SellDraftMediaItem> {
  const fd = new FormData();
  // Contract: multipart `file` + `kind`. No Content-Type header — the browser
  // supplies the multipart boundary.
  fd.append('file', file);
  fd.append('kind', kind);
  const res = await fetch(url(apiUrl, '/listings/drafts/me/images'), {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: fd,
    cache: 'no-store',
  });
  if (!res.ok) throw await toError(res);
  const raw = await res.json().catch(() => null);
  const item = mediaItemFrom(raw, kind);
  if (!item) {
    throw new SellDraftApiError(500, 'The staged image response was not understood.');
  }
  return item;
}

export async function deleteSellDraftImage(
  token: string,
  apiUrl: string,
  id: string,
): Promise<void> {
  const res = await fetch(
    url(apiUrl, `/listings/drafts/me/images/${encodeURIComponent(id)}`),
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    },
  );
  // 204 on success; a 404 means it is already gone, which is just as good.
  if (res.ok || res.status === 404) return;
  throw await toError(res);
}

export async function orderSellDraftImages(
  token: string,
  apiUrl: string,
  kind: SellDraftKind,
  ids: string[],
): Promise<SellDraftMediaItem[]> {
  const res = await fetch(url(apiUrl, '/listings/drafts/me/images/order'), {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ kind, ids }),
    cache: 'no-store',
  });
  if (!res.ok) throw await toError(res);
  const raw = await res.json().catch(() => null);
  return mediaListFrom(raw, kind);
}

/**
 * Turn a staged Cloudinary URL back into a File so the existing preview,
 * ordering, audit and publish code paths (all File-based) keep working after
 * a reload. The staged id is tracked separately by the hook — this file is
 * never uploaded again.
 */
export async function fetchStagedFile(
  stagedUrl: string,
  name: string,
): Promise<File> {
  const res = await fetch(stagedUrl, { cache: 'no-store' });
  if (!res.ok) throw new Error(`Staged image fetch failed (${res.status})`);
  const blob = await res.blob();
  const type =
    blob.type ||
    (/\.png(\?|$)/i.test(stagedUrl)
      ? 'image/png'
      : /\.webp(\?|$)/i.test(stagedUrl)
        ? 'image/webp'
        : 'image/jpeg');
  return new File([blob], name, { type });
}
