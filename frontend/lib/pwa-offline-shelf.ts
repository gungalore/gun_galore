/**
 * ALL Outdoor — installed-PWA offline shelf (Phase 4 of the PWA redesign).
 *
 * The ONLY client-side persistence this file adds is a small, versioned
 * IndexedDB store of PUBLIC listing snapshots the member explicitly chose to
 * keep ("Save for offline" on a listing detail page in the installed app).
 *
 * ── What is stored (and what is NOT) ──────────────────────────────────────
 * Exactly the eight public fields in `OfflineListingSnapshot`: listing id,
 * title, price at capture time, public condition label, primary image URL,
 * canonical `/listings/<id>` URL, first-saved time and last-updated time.
 * `normalizeOfflineSnapshot` REBUILDS the object from that whitelist — unknown
 * fields are dropped, never copied — so a caller that passes a full API
 * listing (owner, buyer, email, session token…) cannot leak any of it into
 * IndexedDB. The id pattern and the canonical-URL equality check stop a
 * corrupted or hand-edited record from turning the shelf into a link
 * launcher. Image URLs are limited to https/http or a root-relative path (no
 * data:, blob: or javascript:).
 *
 * ── Account handling — deliberate decision ────────────────────────────────
 * The shelf is NOT account-scoped, so nothing is cleared on sign-out. A
 * snapshot is public catalogue data kept locally by explicit choice, like a
 * browser bookmark; it contains no identity, no session and no private field.
 * Signing out must not silently wipe a member's explicit shelf (shared family
 * device / kiosk flows would lose it for the next person with no warning).
 * The only removal paths are the explicit per-card Remove and the "Clear
 * offline shelf" confirm on /offline. If a future change ever stores anything
 * account-scoped here (for example a user id), that change MUST also clear the
 * store on sign-out — do not widen this schema without revisiting that rule.
 *
 * ── Failure behaviour ─────────────────────────────────────────────────────
 * IndexedDB can be missing (private modes / locked-down browsers), blocked,
 * or out of quota. Every read path returns an empty/default value instead of
 * throwing; `saveOfflineSnapshot` returns `{ ok: false, reason }` so the
 * toggle can tell the member what happened. Nothing here can crash a page.
 *
 * ── Versioning ────────────────────────────────────────────────────────────
 * `OFFLINE_SHELF_DB_NAME` is opened at `OFFLINE_SHELF_DB_VERSION` (currently
 * 1). `onupgradeneeded` creates the `listings` object store keyed by `id`.
 * Each record carries `schema: OFFLINE_SNAPSHOT_SCHEMA`. On read, any record
 * whose schema/version does not match the current one is ignored (and so
 * hidden from the shelf) rather than guessed at; a future schema bump adds an
 * `oldVersion` branch in `openShelfDb` and bumps `OFFLINE_SNAPSHOT_SCHEMA`.
 * The DB is deliberately client-only: no service worker, API or app code reads
 * or writes it.
 */

export const OFFLINE_SHELF_DB_NAME = 'gg-pwa-offline-shelf';
/** Bump only with an `oldVersion` branch in openShelfDb(). */
export const OFFLINE_SHELF_DB_VERSION = 1;
export const OFFLINE_SHELF_STORE = 'listings';
/** Shape version written into every record. Unknown versions are ignored. */
export const OFFLINE_SNAPSHOT_SCHEMA = 1;

/** Same-tab notification fired after save/remove/clear (see subscribe below). */
export const OFFLINE_SHELF_EVENT = 'gg:pwa-offline-shelf';

/**
 * A captured price is a snapshot, not a live quote. After a day the shelf
 * marks it stale so the member checks online before buying.
 */
export const OFFLINE_SNAPSHOT_STALE_AFTER_MS = 24 * 60 * 60 * 1000;

const MAX_TITLE_LENGTH = 200;
const MAX_CONDITION_LENGTH = 60;
const MAX_IMAGE_URL_LENGTH = 2048;
const MAX_PRICE_CENTS = 1_000_000_000_000;
/** Listing ids are opaque cuid/uuid-ish tokens — no path or query characters. */
const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/** The only fields persisted for a saved listing. All are public. */
export interface OfflineListingSnapshot {
  schema: typeof OFFLINE_SNAPSHOT_SCHEMA;
  id: string;
  title: string;
  /** Listing price in ZAR cents at capture time; null when no fixed price was shown. */
  priceCents: number | null;
  /** Public condition label at capture time (e.g. "Like new"); null if unknown. */
  condition: string | null;
  /** Primary image URL at capture time; https/http or a root-relative path. */
  imageUrl: string | null;
  /** Canonical relative listing URL — always `/listings/<id>`. */
  url: string;
  /** Epoch ms — first time the listing was saved on this device. */
  savedAt: number;
  /** Epoch ms — last time the public summary was captured/refreshed. */
  updatedAt: number;
}

/** The public summary a listing page passes in. Extra fields are ignored. */
export interface OfflineListingInput {
  id: string;
  title: string;
  priceCents: number | null;
  condition?: string | null;
  imageUrl?: string | null;
}

export type OfflineShelfFailureReason =
  | 'unsupported'
  | 'quota'
  | 'invalid'
  | 'error';

export type SaveOfflineSnapshotResult =
  | { ok: true; snapshot: OfflineListingSnapshot }
  | { ok: false; reason: OfflineShelfFailureReason };

// ─── Pure validation / normalisation (unit-tested without a browser) ───────

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function cleanTitle(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const title = value.replace(/\s+/g, ' ').trim();
  if (!title || title.length > MAX_TITLE_LENGTH) return null;
  return title;
}

/**
 * null = no image; string = usable URL; undefined = present but rejected.
 * Only http(s) absolute URLs or root-relative paths are accepted. Protocol-
 * relative (`//host/...`) and non-web schemes (data:, blob:, javascript:)
 * are rejected because this URL is rendered as an `<img src>` from local
 * storage and must never become an arbitrary fetch/exec vector.
 */
function normalizeImageUrl(value: unknown): string | null | undefined {
  if (value == null) return null;
  if (typeof value !== 'string') return undefined;
  const raw = value.trim();
  if (
    !raw ||
    raw.length > MAX_IMAGE_URL_LENGTH ||
    /[\u0000-\u001f\u007f\s]/.test(raw)
  ) {
    return undefined;
  }
  if (raw.startsWith('/')) {
    if (raw.startsWith('//')) return undefined;
    return raw;
  }
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return undefined;
    if (parsed.username || parsed.password) return undefined;
    return parsed.href;
  } catch {
    return undefined;
  }
}

/**
 * Validate a stored record and rebuild it from the PUBLIC whitelist only.
 * Returns null for anything malformed, for a wrong/unknown schema version and
 * for non-integer money — callers drop those records silently. Timestamps
 * default to `now`/`savedAt` when absent so this also serves as the builder.
 */
export function normalizeOfflineSnapshot(
  raw: unknown,
  now: number = Date.now(),
): OfflineListingSnapshot | null {
  if (!isRecord(raw)) return null;
  // Unknown/older record shapes are ignored, not migrated on the fly.
  if (raw.schema !== OFFLINE_SNAPSHOT_SCHEMA) return null;

  const id = typeof raw.id === 'string' ? raw.id : '';
  if (!ID_PATTERN.test(id)) return null;

  const title = cleanTitle(raw.title);
  if (!title) return null;

  // The only URL ever persisted for a snapshot is the canonical one.
  if (raw.url !== `/listings/${id}`) return null;

  let priceCents: number | null = null;
  if (raw.priceCents != null) {
    const price = raw.priceCents;
    if (
      typeof price !== 'number' ||
      !Number.isFinite(price) ||
      !Number.isInteger(price) ||
      price < 0 ||
      price > MAX_PRICE_CENTS
    ) {
      return null;
    }
    priceCents = price;
  }

  let condition: string | null = null;
  if (raw.condition != null) {
    if (typeof raw.condition !== 'string') return null;
    const cleaned = raw.condition.replace(/\s+/g, ' ').trim();
    if (cleaned.length > MAX_CONDITION_LENGTH) return null;
    condition = cleaned || null;
  }

  let imageUrl: string | null = null;
  if (raw.imageUrl != null) {
    const normalized = normalizeImageUrl(raw.imageUrl);
    if (normalized === undefined) return null;
    imageUrl = normalized;
  }

  const savedAtRaw = raw.savedAt ?? now;
  const updatedAtRaw = raw.updatedAt ?? savedAtRaw;
  if (
    typeof savedAtRaw !== 'number' ||
    !Number.isFinite(savedAtRaw) ||
    savedAtRaw <= 0 ||
    typeof updatedAtRaw !== 'number' ||
    !Number.isFinite(updatedAtRaw) ||
    updatedAtRaw <= 0
  ) {
    return null;
  }
  const savedAt = Math.trunc(savedAtRaw);
  // A refresh can never make the record older than when it was saved.
  const updatedAt = Math.max(savedAt, Math.trunc(updatedAtRaw));

  // ⚠️ Built field-by-field on purpose: nothing else from `raw` survives.
  return {
    schema: OFFLINE_SNAPSHOT_SCHEMA,
    id,
    title,
    priceCents,
    condition,
    imageUrl,
    url: `/listings/${id}`,
    savedAt,
    updatedAt,
  };
}

/**
 * Build the snapshot for a listing page's public summary. `previous` (the
 * existing record for this id) keeps the original savedAt; updatedAt always
 * moves to `now`. Returns null for an invalid id/title so callers never
 * persist a bad record.
 */
export function buildOfflineSnapshot(
  input: OfflineListingInput,
  previous?: OfflineListingSnapshot | null,
  now: number = Date.now(),
): OfflineListingSnapshot | null {
  if (!isRecord(input)) return null;
  const id = typeof input.id === 'string' ? input.id.trim() : '';
  if (!ID_PATTERN.test(id)) return null;

  const rawTitle = typeof input.title === 'string' ? input.title : '';
  const title = rawTitle
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_TITLE_LENGTH);
  if (!title) return null;

  const rawCondition =
    typeof input.condition === 'string'
      ? input.condition.replace(/\s+/g, ' ').trim().slice(0, MAX_CONDITION_LENGTH)
      : null;

  const rawPrice = input.priceCents;
  const priceCents =
    typeof rawPrice === 'number' &&
    Number.isFinite(rawPrice) &&
    Number.isInteger(rawPrice) &&
    rawPrice >= 0 &&
    rawPrice <= MAX_PRICE_CENTS
      ? rawPrice
      : null;

  const savedAt = previous ? previous.savedAt : now;
  return normalizeOfflineSnapshot(
    {
      schema: OFFLINE_SNAPSHOT_SCHEMA,
      id,
      title,
      priceCents,
      condition: rawCondition || null,
      imageUrl: input.imageUrl ?? null,
      url: `/listings/${id}`,
      savedAt,
      updatedAt: Math.max(savedAt, now),
    },
    now,
  );
}

/** Has the public summary changed since the snapshot was captured? */
export function sameOfflineListingSummary(
  a: Pick<
    OfflineListingSnapshot,
    'title' | 'priceCents' | 'condition' | 'imageUrl'
  >,
  b: Pick<
    OfflineListingSnapshot,
    'title' | 'priceCents' | 'condition' | 'imageUrl'
  >,
): boolean {
  return (
    a.title === b.title &&
    a.priceCents === b.priceCents &&
    a.condition === b.condition &&
    a.imageUrl === b.imageUrl
  );
}

/** Older than a day → captured price/availability may no longer be true. */
export function isOfflineSnapshotStale(
  updatedAt: number,
  now: number = Date.now(),
): boolean {
  return now - updatedAt > OFFLINE_SNAPSHOT_STALE_AFTER_MS;
}

export type OfflineAgeTranslate = (
  key: string,
  values?: Record<string, string | number>,
) => string;

/** Short, non-live "Updated …" label for a shelf card. */
export function offlineSnapshotAgeLabel(
  updatedAt: number,
  now: number = Date.now(),
  translate?: OfflineAgeTranslate,
): string {
  const diff = Math.max(0, now - updatedAt);
  if (diff < 60_000) {
    return translate
      ? translate('OfflineShelf_updatedJustNow')
      : 'Updated just now';
  }
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 60) {
    return translate
      ? translate('OfflineShelf_updatedMinutes', { minutes })
      : `Updated ${minutes} min ago`;
  }
  const hours = Math.floor(diff / 3_600_000);
  if (hours < 24) {
    return translate
      ? translate('OfflineShelf_updatedHours', { hours })
      : `Updated ${hours} h ago`;
  }
  const days = Math.floor(diff / 86_400_000);
  return translate
    ? translate('OfflineShelf_updatedDays', { days })
    : `Updated ${days} day${days === 1 ? '' : 's'} ago`;
}

// ─── IndexedDB access ─────────────────────────────────────────────────────

class OfflineShelfUnsupportedError extends Error {
  constructor() {
    super('IndexedDB is not available');
    this.name = 'OfflineShelfUnsupportedError';
  }
}

let dbPromise: Promise<IDBDatabase> | null = null;

function getIndexedDb(): IDBFactory | undefined {
  try {
    return typeof indexedDB === 'undefined' ? undefined : indexedDB;
  } catch {
    return undefined;
  }
}

/** True when this browser exposes IndexedDB at all (it may still be blocked). */
export function offlineShelfSupported(): boolean {
  return getIndexedDb() !== undefined;
}

function openShelfDb(): Promise<IDBDatabase> {
  const factory = getIndexedDb();
  if (!factory) return Promise.reject(new OfflineShelfUnsupportedError());

  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      let request: IDBOpenDBRequest;
      try {
        request = factory.open(OFFLINE_SHELF_DB_NAME, OFFLINE_SHELF_DB_VERSION);
      } catch (err) {
        reject(err);
        return;
      }

      request.onupgradeneeded = () => {
        const db = request.result;
        // v1: the only store. Future versions branch on `event.oldVersion`
        // here; new record shapes get a new OFFLINE_SNAPSHOT_SCHEMA.
        if (!db.objectStoreNames.contains(OFFLINE_SHELF_STORE)) {
          db.createObjectStore(OFFLINE_SHELF_STORE, { keyPath: 'id' });
        }
      };

      request.onsuccess = () => {
        const db = request.result;
        // Another tab opening a newer DB version needs this connection closed.
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      request.onerror = () =>
        reject(request.error ?? new Error('Could not open the offline shelf'));
      request.onblocked = () =>
        reject(new Error('The offline shelf is blocked by another tab'));
    });
    // If the open failed, let the next call try again from scratch.
    dbPromise.catch(() => {
      dbPromise = null;
    });
  }
  return dbPromise;
}

function awaitRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function awaitTransaction(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

function failureReason(err: unknown): OfflineShelfFailureReason {
  if (err instanceof OfflineShelfUnsupportedError) return 'unsupported';
  const e = err as { name?: string; code?: number } | null | undefined;
  if (
    e &&
    (e.name === 'QuotaExceededError' ||
      e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
      e.code === 22 ||
      e.code === 1014)
  ) {
    return 'quota';
  }
  if (e?.name === 'OfflineShelfUnsupportedError') return 'unsupported';
  return 'error';
}

function emitOfflineShelfChanged(): void {
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event(OFFLINE_SHELF_EVENT));
    }
  } catch {
    /* notification is best-effort */
  }
}

/** Same-tab change subscription (save / remove / clear from anywhere). */
export function subscribeOfflineShelf(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(OFFLINE_SHELF_EVENT, listener);
  return () => window.removeEventListener(OFFLINE_SHELF_EVENT, listener);
}

/**
 * Save (or refresh) one listing snapshot. The only way a record enters the
 * store. Preserves the original savedAt on a refresh; updatedAt becomes now.
 * Never throws: quota / unsupported / invalid all come back as `{ ok:false }`.
 */
export async function saveOfflineSnapshot(
  input: OfflineListingInput,
  now: number = Date.now(),
): Promise<SaveOfflineSnapshotResult> {
  if (!isRecord(input) || typeof input.id !== 'string' || !ID_PATTERN.test(input.id)) {
    return { ok: false, reason: 'invalid' };
  }

  let txForAbort: IDBTransaction | null = null;
  try {
    const db = await openShelfDb();
    const tx = db.transaction(OFFLINE_SHELF_STORE, 'readwrite');
    txForAbort = tx;
    const done = awaitTransaction(tx);
    // We may abort deliberately (invalid input) — keep that rejection handled.
    done.catch(() => {});
    const store = tx.objectStore(OFFLINE_SHELF_STORE);

    const rawExisting: unknown = await awaitRequest(store.get(input.id));
    const previous = normalizeOfflineSnapshot(rawExisting);
    const snapshot = buildOfflineSnapshot(input, previous, now);
    if (!snapshot) {
      try {
        tx.abort();
      } catch {
        /* already finished */
      }
      return { ok: false, reason: 'invalid' };
    }

    await awaitRequest(store.put(snapshot));
    await done;
    txForAbort = null;
    emitOfflineShelfChanged();
    return { ok: true, snapshot };
  } catch (err) {
    void txForAbort;
    return { ok: false, reason: failureReason(err) };
  }
}

export async function getOfflineSnapshot(
  id: string,
): Promise<OfflineListingSnapshot | null> {
  if (typeof id !== 'string' || !ID_PATTERN.test(id)) return null;
  try {
    const db = await openShelfDb();
    const tx = db.transaction(OFFLINE_SHELF_STORE, 'readonly');
    const done = awaitTransaction(tx);
    done.catch(() => {});
    const raw: unknown = await awaitRequest(tx.objectStore(OFFLINE_SHELF_STORE).get(id));
    await done;
    return normalizeOfflineSnapshot(raw);
  } catch {
    return null;
  }
}

/**
 * All valid snapshots, most recently refreshed first. Malformed, foreign-
 * schema or otherwise invalid records are skipped (never surfaced). Unsupported
 * or failed storage returns an empty shelf rather than an error page.
 */
export async function listOfflineSnapshots(): Promise<OfflineListingSnapshot[]> {
  try {
    const db = await openShelfDb();
    const tx = db.transaction(OFFLINE_SHELF_STORE, 'readonly');
    const done = awaitTransaction(tx);
    done.catch(() => {});
    const raw: unknown = await awaitRequest(tx.objectStore(OFFLINE_SHELF_STORE).getAll());
    await done;
    const rows = Array.isArray(raw) ? raw : [];
    const snapshots: OfflineListingSnapshot[] = [];
    for (const row of rows) {
      const snapshot = normalizeOfflineSnapshot(row);
      if (snapshot) snapshots.push(snapshot);
    }
    // Newest capture first; a stable tie-break keeps the order deterministic.
    snapshots.sort(
      (a, b) =>
        b.updatedAt - a.updatedAt ||
        b.savedAt - a.savedAt ||
        a.title.localeCompare(b.title),
    );
    return snapshots;
  } catch {
    return [];
  }
}

/** Remove one snapshot. Returns false when storage is unavailable/failed. */
export async function removeOfflineSnapshot(id: string): Promise<boolean> {
  if (typeof id !== 'string' || !ID_PATTERN.test(id)) return false;
  try {
    const db = await openShelfDb();
    const tx = db.transaction(OFFLINE_SHELF_STORE, 'readwrite');
    const done = awaitTransaction(tx);
    done.catch(() => {});
    await awaitRequest(tx.objectStore(OFFLINE_SHELF_STORE).delete(id));
    await done;
    emitOfflineShelfChanged();
    return true;
  } catch {
    return false;
  }
}

/** Wipe the whole shelf (explicit "Clear offline shelf" only). */
export async function clearOfflineShelf(): Promise<boolean> {
  try {
    const db = await openShelfDb();
    const tx = db.transaction(OFFLINE_SHELF_STORE, 'readwrite');
    const done = awaitTransaction(tx);
    done.catch(() => {});
    await awaitRequest(tx.objectStore(OFFLINE_SHELF_STORE).clear());
    await done;
    emitOfflineShelfChanged();
    return true;
  } catch {
    return false;
  }
}
