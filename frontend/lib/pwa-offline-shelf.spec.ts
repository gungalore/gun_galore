// @vitest-environment jsdom
//
// lib/pwa-offline-shelf.spec.ts — PWA offline shelf storage (Phase 4).
//
// Two layers are covered:
//   • the pure validation/normalisation/staleness helpers, and
//   • the real IndexedDB code path, against a tiny in-memory IDB fake
//     (the repo has no fake-indexeddb dependency). The fake implements only
//     the surface this module uses: open + onupgradeneeded, get/getAll/put/
//     delete/clear inside a transaction, and quota failure on put.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTranslator } from 'use-intl/core';
import afMessages from '@/messages/af.json';
import type * as ShelfModule from './pwa-offline-shelf';

type Row = Record<string, unknown>;

interface Req<T = unknown> {
  result: T;
  error: unknown;
  onsuccess: ((e: unknown) => void) | null;
  onerror: ((e: unknown) => void) | null;
  onupgradeneeded?: ((e: unknown) => void) | null;
  onblocked?: ((e: unknown) => void) | null;
}

function namedError(name: string, message: string): Error {
  const err = new Error(message);
  err.name = name;
  return err;
}

function createFakeIndexedDb(options: { quotaExceeded?: boolean } = {}) {
  interface FakeTransaction {
    error: unknown;
    oncomplete: ((e: unknown) => void) | null;
    onerror: ((e: unknown) => void) | null;
    onabort: ((e: unknown) => void) | null;
    aborted: boolean;
    abort(): void;
    objectStore(name: string): FakeObjectStore;
  }
  interface FakeObjectStore {
    get(key: string): Req;
    getAll(): Req;
    put(value: Row): Req;
    delete(key: string): Req;
    clear(): Req;
  }
  interface FakeDatabase {
    name: string;
    version: number;
    data: Map<string, Map<string, Row>>;
    objectStoreNames: { contains(name: string): boolean };
    createObjectStore(name: string, opts?: { keyPath?: string }): unknown;
    transaction(names: string | string[], mode?: string): FakeTransaction;
  }

  const databases = new Map<string, FakeDatabase>();
  const opened: { name: string; version: number }[] = [];
  const createdStores: { name: string; keyPath?: string }[] = [];

  function makeTransaction(db: FakeDatabase): FakeTransaction {
    let pending = 0;
    let completed = false;
    let completionTimer: ReturnType<typeof setTimeout> | null = null;

    const tx: FakeTransaction = {
      error: null,
      oncomplete: null,
      onerror: null,
      onabort: null,
      aborted: false,
      abort() {
        if (tx.aborted || completed) return;
        tx.aborted = true;
        tx.error = namedError('AbortError', 'The transaction was aborted');
        queueMicrotask(() => tx.onabort?.({ target: tx }));
      },
      objectStore(name: string): FakeObjectStore {
        const store = db.data.get(name);
        if (!store) throw namedError('NotFoundError', `No object store ${name}`);
        return {
          get: (key: string) =>
            makeRequest(() => {
              const row = store.get(String(key));
              return row ? { ...row } : undefined;
            }),
          getAll: () =>
            makeRequest(() => [...store.values()].map((row) => ({ ...row }))),
          put: (value: Row) =>
            makeRequest(() => {
              if (options.quotaExceeded) {
                throw namedError('QuotaExceededError', 'The quota has been exceeded');
              }
              const key = String(value.id);
              store.set(key, { ...value });
              return key;
            }),
          delete: (key: string) =>
            makeRequest(() => {
              store.delete(String(key));
              return undefined;
            }),
          clear: () =>
            makeRequest(() => {
              store.clear();
              return undefined;
            }),
        };
      },
    };

    function scheduleComplete() {
      if (completionTimer) clearTimeout(completionTimer);
      completionTimer = setTimeout(() => {
        if (!tx.aborted && !completed && pending === 0) {
          completed = true;
          tx.oncomplete?.({ target: tx });
        }
      }, 0);
    }

    function makeRequest<T>(exec: () => T): Req<T> {
      const req: Req<T> = {
        result: undefined as unknown as T,
        error: null,
        onsuccess: null,
        onerror: null,
      };
      pending += 1;
      queueMicrotask(() => {
        if (tx.aborted) {
          pending -= 1;
          return;
        }
        try {
          const value = exec();
          req.result = value;
          pending -= 1;
          req.onsuccess?.({ target: req });
          if (pending === 0) scheduleComplete();
        } catch (err) {
          pending -= 1;
          req.error = err;
          tx.error = err;
          req.onerror?.({ target: req });
          tx.onerror?.({ target: tx });
          tx.onabort?.({ target: tx });
        }
      });
      return req;
    }

    return tx;
  }

  function createDb(name: string, version: number): FakeDatabase {
    const data = new Map<string, Map<string, Row>>();
    const db: FakeDatabase = {
      name,
      version,
      data,
      objectStoreNames: { contains: (storeName: string) => data.has(storeName) },
      createObjectStore(storeName: string, opts?: { keyPath?: string }) {
        data.set(storeName, new Map());
        createdStores.push({ name: storeName, keyPath: opts?.keyPath });
        return {};
      },
      transaction() {
        return makeTransaction(db);
      },
    };
    return db;
  }

  const factory = {
    open(name: string, version = 1) {
      opened.push({ name, version });
      const req: Req<FakeDatabase> = {
        result: undefined as unknown as FakeDatabase,
        error: null,
        onsuccess: null,
        onerror: null,
        onupgradeneeded: null,
        onblocked: null,
      };
      queueMicrotask(() => {
        let db = databases.get(name);
        let upgraded = false;
        let oldVersion = 0;
        if (!db) {
          db = createDb(name, version);
          databases.set(name, db);
          upgraded = true;
        } else if (db.version < version) {
          oldVersion = db.version;
          db.version = version;
          upgraded = true;
        }
        req.result = db;
        try {
          if (upgraded) {
            req.onupgradeneeded?.({ target: req, oldVersion, newVersion: version });
          }
          req.onsuccess?.({ target: req });
        } catch (err) {
          req.error = err;
          req.onerror?.({ target: req });
        }
      });
      return req;
    },
  };

  return {
    factory,
    opened,
    createdStores,
    databases,
    /** Write a raw record straight into a store (simulates tampering/old data). */
    seed(storeName: string, row: Row) {
      const db = [...databases.values()][0];
      const store = db?.data.get(storeName);
      if (!store) throw new Error(`No store ${storeName}`);
      store.set(String(row.id), { ...row });
    },
    /** Delete the whole database (fresh-install simulation). */
    reset() {
      databases.clear();
    },
  };
}

const LISTING_ID = 'clx9listing01';
const BASE_NOW = 1_760_000_000_000;

const VALID = {
  schema: 1,
  id: LISTING_ID,
  title: 'Weihrauch HW35 air rifle',
  priceCents: 425_000,
  condition: 'Like New',
  imageUrl: 'https://res.cloudinary.com/alloutdoor/image/upload/sample.jpg',
  url: `/listings/${LISTING_ID}`,
  savedAt: BASE_NOW - 120_000,
  updatedAt: BASE_NOW - 60_000,
};

const INPUT = {
  id: LISTING_ID,
  title: VALID.title,
  priceCents: VALID.priceCents,
  condition: VALID.condition,
  imageUrl: VALID.imageUrl,
};

let fake: ReturnType<typeof createFakeIndexedDb>;
let mod: typeof import('./pwa-offline-shelf');

beforeEach(async () => {
  fake = createFakeIndexedDb();
  vi.stubGlobal('indexedDB', fake.factory);
  vi.resetModules();
  mod = await import('./pwa-offline-shelf');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// ─── Snapshot validation ──────────────────────────────────────────────────

describe('normalizeOfflineSnapshot — public whitelist only', () => {
  it('accepts a valid record and drops every non-public field', () => {
    const result = mod.normalizeOfflineSnapshot({
      ...VALID,
      // Anything a careless caller could pass alongside the public summary:
      ownerEmail: 'seller@example.com',
      accessToken: 'eyJ-secret-token',
      buyerName: 'Sam',
      email: 'leak@example.com',
    });
    expect(result).toEqual(VALID);
    expect(Object.keys(result!).sort()).toEqual(
      [
        'condition',
        'id',
        'imageUrl',
        'priceCents',
        'savedAt',
        'schema',
        'title',
        'updatedAt',
        'url',
      ].sort(),
    );
    expect(JSON.stringify(result)).not.toMatch(/token|email|owner|buyer/i);
  });

  it('normalises whitespace in title and condition and keeps a root-relative image', () => {
    const result = mod.normalizeOfflineSnapshot({
      ...VALID,
      title: '  Weihrauch   HW35 ',
      condition: '  Like   New ',
      imageUrl: '/uploads/listing.jpg',
    });
    expect(result?.title).toBe('Weihrauch HW35');
    expect(result?.condition).toBe('Like New');
    expect(result?.imageUrl).toBe('/uploads/listing.jpg');
  });

  it('allows null price / condition / image', () => {
    const result = mod.normalizeOfflineSnapshot({
      ...VALID,
      priceCents: null,
      condition: null,
      imageUrl: null,
    });
    expect(result).not.toBeNull();
    expect(result?.priceCents).toBeNull();
    expect(result?.condition).toBeNull();
    expect(result?.imageUrl).toBeNull();
  });

  it('fills missing timestamps from `now` (builder use) but rejects non-positive ones', () => {
    const { savedAt: _s, updatedAt: _u, ...rest } = VALID;
    const built = mod.normalizeOfflineSnapshot(rest, BASE_NOW);
    expect(built?.savedAt).toBe(BASE_NOW);
    expect(built?.updatedAt).toBe(BASE_NOW);
    expect(mod.normalizeOfflineSnapshot({ ...VALID, savedAt: 0 })).toBeNull();
    expect(mod.normalizeOfflineSnapshot({ ...VALID, updatedAt: -5 })).toBeNull();
  });

  it('never lets updatedAt be earlier than savedAt', () => {
    const result = mod.normalizeOfflineSnapshot({
      ...VALID,
      savedAt: BASE_NOW,
      updatedAt: BASE_NOW - 10_000,
    });
    expect(result?.savedAt).toBe(BASE_NOW);
    expect(result?.updatedAt).toBe(BASE_NOW);
  });
});

describe('normalizeOfflineSnapshot — schema versioning', () => {
  it('ignores records from another schema version instead of guessing', () => {
    expect(mod.normalizeOfflineSnapshot({ ...VALID, schema: 2 })).toBeNull();
    expect(mod.normalizeOfflineSnapshot({ ...VALID, schema: 0 })).toBeNull();
    expect(mod.normalizeOfflineSnapshot({ ...VALID, schema: '1' })).toBeNull();
    const { schema: _drop, ...noSchema } = VALID;
    expect(mod.normalizeOfflineSnapshot(noSchema)).toBeNull();
  });

  it('pins the DB name and version contract', () => {
    expect(mod.OFFLINE_SHELF_DB_NAME).toBe('gg-pwa-offline-shelf');
    expect(mod.OFFLINE_SHELF_DB_VERSION).toBe(1);
    expect(mod.OFFLINE_SHELF_STORE).toBe('listings');
    expect(mod.OFFLINE_SNAPSHOT_SCHEMA).toBe(1);
  });
});

describe('normalizeOfflineSnapshot — rejects unsafe or malformed input', () => {
  it.each([
    ['a non-object', null],
    ['an array', []],
    ['an empty id', { ...VALID, id: '' }],
    ['a path-traversal id', { ...VALID, id: '../admin' }],
    ['an over-long id', { ...VALID, id: 'a'.repeat(65) }],
    ['an empty title', { ...VALID, title: '   ' }],
    ['an over-long title', { ...VALID, title: 'x'.repeat(201) }],
    ['a non-canonical URL', { ...VALID, url: 'https://evil.example/listings/x' }],
    ['a URL for another listing', { ...VALID, url: '/listings/someone-else' }],
    ['a negative price', { ...VALID, priceCents: -1 }],
    ['a fractional-cents price', { ...VALID, priceCents: 10.5 }],
    ['a NaN price', { ...VALID, priceCents: Number.NaN }],
    ['a string price', { ...VALID, priceCents: '425000' }],
    ['a javascript: image', { ...VALID, imageUrl: 'javascript:alert(1)' }],
    ['a data: image', { ...VALID, imageUrl: 'data:image/png;base64,AAAA' }],
    ['a protocol-relative image', { ...VALID, imageUrl: '//evil.example/x.jpg' }],
    ['an image with whitespace', { ...VALID, imageUrl: 'https://x.test/a b.jpg' }],
    ['an over-long condition', { ...VALID, condition: 'c'.repeat(61) }],
    ['a non-string condition', { ...VALID, condition: 42 }],
  ])('rejects %s', (_label, value) => {
    expect(mod.normalizeOfflineSnapshot(value)).toBeNull();
  });
});

describe('buildOfflineSnapshot', () => {
  it('builds a canonical record from the public listing summary', () => {
    const built = mod.buildOfflineSnapshot(
      {
        ...INPUT,
        // Extra fields on the input must not survive.
        ...({ ownerId: 'user-1', phone: '0821234567' } as object),
      },
      null,
      BASE_NOW,
    );
    expect(built).toEqual({
      schema: 1,
      id: LISTING_ID,
      title: VALID.title,
      priceCents: VALID.priceCents,
      condition: 'Like New',
      imageUrl: VALID.imageUrl,
      url: `/listings/${LISTING_ID}`,
      savedAt: BASE_NOW,
      updatedAt: BASE_NOW,
    });
    expect(JSON.stringify(built)).not.toMatch(/owner|phone|0821234567/);
  });

  it('keeps the original savedAt and moves updatedAt on refresh', () => {
    const built = mod.buildOfflineSnapshot(INPUT, VALID as never, BASE_NOW);
    expect(built?.savedAt).toBe(VALID.savedAt);
    expect(built?.updatedAt).toBe(BASE_NOW);
  });

  it('returns null for an invalid id or empty title instead of storing junk', () => {
    expect(mod.buildOfflineSnapshot({ ...INPUT, id: 'has space' }, null, BASE_NOW)).toBeNull();
    expect(mod.buildOfflineSnapshot({ ...INPUT, title: '   ' }, null, BASE_NOW)).toBeNull();
  });

  it('detects when the live public summary moved on', () => {
    const before = mod.buildOfflineSnapshot(INPUT, null, BASE_NOW)!;
    const same = mod.buildOfflineSnapshot(INPUT, before, BASE_NOW + 5_000)!;
    const cheaper = mod.buildOfflineSnapshot({ ...INPUT, priceCents: 400_000 }, before, BASE_NOW + 5_000)!;
    const renamed = mod.buildOfflineSnapshot({ ...INPUT, title: 'Another title' }, before, BASE_NOW + 5_000)!;
    expect(mod.sameOfflineListingSummary(before, same)).toBe(true);
    expect(mod.sameOfflineListingSummary(before, cheaper)).toBe(false);
    expect(mod.sameOfflineListingSummary(before, renamed)).toBe(false);
  });
});

describe('staleness and age labels', () => {
  it('is fresh for the first day and stale after it', () => {
    const day = mod.OFFLINE_SNAPSHOT_STALE_AFTER_MS;
    expect(mod.isOfflineSnapshotStale(BASE_NOW, BASE_NOW + day)).toBe(false);
    expect(mod.isOfflineSnapshotStale(BASE_NOW, BASE_NOW + day + 1)).toBe(true);
    expect(mod.isOfflineSnapshotStale(BASE_NOW, BASE_NOW - 1_000)).toBe(false);
  });

  it('formats a short age label', () => {
    expect(mod.offlineSnapshotAgeLabel(BASE_NOW, BASE_NOW + 30_000)).toBe('Updated just now');
    expect(mod.offlineSnapshotAgeLabel(BASE_NOW, BASE_NOW + 5 * 60_000)).toBe('Updated 5 min ago');
    expect(mod.offlineSnapshotAgeLabel(BASE_NOW, BASE_NOW + 3 * 3_600_000)).toBe('Updated 3 h ago');
    expect(mod.offlineSnapshotAgeLabel(BASE_NOW, BASE_NOW + 26 * 3_600_000)).toBe('Updated 1 day ago');
    expect(mod.offlineSnapshotAgeLabel(BASE_NOW, BASE_NOW + 3 * 86_400_000)).toBe('Updated 3 days ago');
  });

  it('localizes age labels when a translator is supplied', () => {
    const translate = createTranslator({
      locale: 'af',
      messages: afMessages as never,
      namespace: 'OfflineUi',
    } as never) as unknown as (
      key: string,
      values?: Record<string, string | number>,
    ) => string;
    expect(mod.offlineSnapshotAgeLabel(BASE_NOW, BASE_NOW + 30_000, translate)).toBe('Pas opgedateer');
    expect(mod.offlineSnapshotAgeLabel(BASE_NOW, BASE_NOW + 5 * 60_000, translate)).toBe('Opgedateer 5 min gelede');
    expect(mod.offlineSnapshotAgeLabel(BASE_NOW, BASE_NOW + 3 * 3_600_000, translate)).toBe('Opgedateer 3 u gelede');
    expect(mod.offlineSnapshotAgeLabel(BASE_NOW, BASE_NOW + 26 * 3_600_000, translate)).toBe('Opgedateer 1 dag gelede');
    expect(mod.offlineSnapshotAgeLabel(BASE_NOW, BASE_NOW + 3 * 86_400_000, translate)).toBe('Opgedateer 3 dae gelede');
  });
});

// ─── IndexedDB behaviour ──────────────────────────────────────────────────

describe('offline shelf IndexedDB store', () => {
  it('opens version 1 and creates the listings store keyed by id', async () => {
    const result = await mod.saveOfflineSnapshot(INPUT, BASE_NOW);
    expect(result.ok).toBe(true);
    expect(fake.opened[0]).toEqual({ name: 'gg-pwa-offline-shelf', version: 1 });
    expect(fake.createdStores).toContainEqual({ name: 'listings', keyPath: 'id' });
  });

  it('saves, reads and lists a snapshot', async () => {
    const saved = await mod.saveOfflineSnapshot(INPUT, BASE_NOW);
    expect(saved).toMatchObject({ ok: true });
    expect(await mod.getOfflineSnapshot(LISTING_ID)).toEqual({
      schema: 1,
      id: LISTING_ID,
      title: VALID.title,
      priceCents: VALID.priceCents,
      condition: 'Like New',
      imageUrl: VALID.imageUrl,
      url: `/listings/${LISTING_ID}`,
      savedAt: BASE_NOW,
      updatedAt: BASE_NOW,
    });
    const list = await mod.listOfflineSnapshots();
    expect(list).toHaveLength(1);
    expect(list[0].id).toBe(LISTING_ID);
  });

  it('refreshes an existing snapshot in place (one record, savedAt kept, price updated)', async () => {
    await mod.saveOfflineSnapshot(INPUT, BASE_NOW);
    const later = BASE_NOW + 60_000;
    const refreshed = await mod.saveOfflineSnapshot(
      { ...INPUT, priceCents: 399_000 },
      later,
    );
    expect(refreshed.ok).toBe(true);
    const list = await mod.listOfflineSnapshots();
    expect(list).toHaveLength(1);
    expect(list[0].priceCents).toBe(399_000);
    expect(list[0].savedAt).toBe(BASE_NOW);
    expect(list[0].updatedAt).toBe(later);
  });

  it('orders snapshots by most recently updated', async () => {
    await mod.saveOfflineSnapshot(INPUT, BASE_NOW);
    await mod.saveOfflineSnapshot({ ...INPUT, id: 'clx9listing02', title: 'Second' }, BASE_NOW + 1_000);
    const list = await mod.listOfflineSnapshots();
    expect(list.map((s) => s.id)).toEqual(['clx9listing02', LISTING_ID]);
  });

  it('removes one snapshot and leaves the rest', async () => {
    await mod.saveOfflineSnapshot(INPUT, BASE_NOW);
    await mod.saveOfflineSnapshot({ ...INPUT, id: 'clx9listing02', title: 'Second' }, BASE_NOW + 1_000);
    expect(await mod.removeOfflineSnapshot(LISTING_ID)).toBe(true);
    expect((await mod.listOfflineSnapshots()).map((s) => s.id)).toEqual(['clx9listing02']);
    expect(await mod.getOfflineSnapshot(LISTING_ID)).toBeNull();
  });

  it('clears the whole shelf', async () => {
    await mod.saveOfflineSnapshot(INPUT, BASE_NOW);
    await mod.saveOfflineSnapshot({ ...INPUT, id: 'clx9listing02', title: 'Second' }, BASE_NOW + 1_000);
    expect(await mod.clearOfflineShelf()).toBe(true);
    expect(await mod.listOfflineSnapshots()).toEqual([]);
  });

  it('skips records whose schema version is not the current one', async () => {
    await mod.saveOfflineSnapshot(INPUT, BASE_NOW);
    fake.seed('listings', { ...VALID, id: 'clx9oldrecord', schema: 0, url: '/listings/clx9oldrecord' });
    fake.seed('listings', { ...VALID, id: 'clx9future', schema: 2, url: '/listings/clx9future' });
    fake.seed('listings', { ...VALID, id: 'clx9badurl', url: 'https://evil.example/' });
    const list = await mod.listOfflineSnapshots();
    expect(list.map((s) => s.id)).toEqual([LISTING_ID]);
  });

  it('notifies same-tab subscribers on save, remove and clear', async () => {
    const listener = vi.fn();
    const unsubscribe = mod.subscribeOfflineShelf(listener);
    await mod.saveOfflineSnapshot(INPUT, BASE_NOW);
    expect(listener).toHaveBeenCalledTimes(1);
    await mod.removeOfflineSnapshot(LISTING_ID);
    expect(listener).toHaveBeenCalledTimes(2);
    await mod.clearOfflineShelf();
    expect(listener).toHaveBeenCalledTimes(3);
    unsubscribe();
    await mod.saveOfflineSnapshot(INPUT, BASE_NOW);
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it('rejects invalid input before touching storage and returns ok:false', async () => {
    const result = await mod.saveOfflineSnapshot(
      { ...INPUT, id: '../escape' },
      BASE_NOW,
    );
    expect(result).toEqual({ ok: false, reason: 'invalid' });
    expect(fake.opened).toHaveLength(0);
    await expect(
      mod.saveOfflineSnapshot({ ...INPUT, title: '  ' }, BASE_NOW),
    ).resolves.toEqual({ ok: false, reason: 'invalid' });
    expect(await mod.getOfflineSnapshot('../escape')).toBeNull();
    expect(await mod.removeOfflineSnapshot('')).toBe(false);
  });
});

describe('offline shelf — quota / unsupported resilience', () => {
  it('returns a quota failure instead of throwing when storage is full', async () => {
    fake = createFakeIndexedDb({ quotaExceeded: true });
    vi.stubGlobal('indexedDB', fake.factory);
    vi.resetModules();
    mod = await import('./pwa-offline-shelf');

    const result = await mod.saveOfflineSnapshot(INPUT, BASE_NOW);
    expect(result).toEqual({ ok: false, reason: 'quota' });
    // Reads still work and report an empty shelf.
    expect(await mod.listOfflineSnapshots()).toEqual([]);
  });

  it('degrades safely when IndexedDB does not exist', async () => {
    vi.stubGlobal('indexedDB', undefined);
    vi.resetModules();
    mod = await import('./pwa-offline-shelf');

    expect(mod.offlineShelfSupported()).toBe(false);
    expect(await mod.listOfflineSnapshots()).toEqual([]);
    expect(await mod.getOfflineSnapshot(LISTING_ID)).toBeNull();
    expect(await mod.removeOfflineSnapshot(LISTING_ID)).toBe(false);
    expect(await mod.clearOfflineShelf()).toBe(false);
    const result = await mod.saveOfflineSnapshot(INPUT, BASE_NOW);
    expect(result).toEqual({ ok: false, reason: 'unsupported' });
  });
});
