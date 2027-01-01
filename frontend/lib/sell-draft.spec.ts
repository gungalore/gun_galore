// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildSellDraftPayload,
  fitSellDraftPayload,
  fullStagedOrder,
  measureSellDraftPayload,
  normaliseDraftMedia,
  normaliseSellDraftPayload,
  orderStagedIds,
  relativeTimePart,
  staleStagedEntries,
  type SellDraftPayload,
  type SellDraftSnapshot,
} from './sell-draft';
import {
  SellDraftApiError,
  deleteSellDraftImage,
  discardSellDraft,
  fetchSellDraft,
  fetchStagedFile,
  orderSellDraftImages,
  putSellDraft,
  uploadSellDraftImage,
} from './sell-draft-api';
import {
  useSellDraft,
  type UseSellDraftOptions,
} from './use-sell-draft';

function snapshot(overrides: Partial<SellDraftSnapshot> = {}): SellDraftSnapshot {
  return {
    form: {
      title: 'Test rifle',
      description: 'A sufficiently long description for the listing.',
      price: '1250',
      compareAtPriceZarCents: '',
      listingType: 'BUY_NOW',
      categoryId: 'cat-1',
      condition: 'GOOD',
      province: 'GAUTENG',
      passFeeToBuyer: false,
      autoAcceptThreshold: '',
      autoDeclineThreshold: '',
      durationDays: '',
      reservePrice: '',
      offerBuyNow: false,
      buyNowPrice: '',
    },
    attrValues: {},
    shippingMethods: ['COURIER'],
    paConsent: false,
    sharePickupAddress: false,
    plannedDealerName: '',
    plannedDealerProvince: '',
    plannedDealerArea: '',
    plannedDealerAddress: '',
    plannedDealerPlaceId: '',
    plannedDealerLat: null,
    plannedDealerLng: null,
    plannedDealerPhone: '',
    plannedDealerWebsite: '',
    plannedDealerEmail: '',
    dealerManual: false,
    pickupAddress: {
      building: '',
      street: '1 Main Road',
      address2: '',
      suburb: 'Suburb',
      city: 'City',
      postalCode: '0001',
      province: 'GAUTENG',
    },
    pickupLat: null,
    pickupLng: null,
    makePickupDefault: false,
    parcel: { weightKg: '1', lengthCm: '10', widthCm: '10', heightCm: '10' },
    parcelConfirmed: false,
    stock: '',
    papersAttested: false,
    testedWorkingAttested: false,
    serialNumber: '',
    activePanel: 1,
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const draftMeta = {
  id: 'draft-1',
  revision: 1,
  schemaVersion: 1,
  expiresAt: '2030-01-01T00:00:00.000Z',
  updatedAt: '2030-01-01T00:00:00.000Z',
};

type FetchRoute = (url: string, init: RequestInit) => Response | Promise<Response>;

function stubFetch(route: FetchRoute) {
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
    route(String(input), init ?? {}),
  );
  vi.stubGlobal('fetch', fn);
  return fn;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// ─────────────────────────── payload ────────────────────────────────
describe('sell draft payload', () => {
  it('whitelists serialisable fields and excludes Files, data URLs, previews and audits', () => {
    const input = {
      ...snapshot({
        form: {
          ...snapshot().form,
          description: 'data:image/jpeg;base64,AAAA',
        },
        attrValues: { colour: 'Black', sneaky: 'data:image/png;base64,BBBB', wood: true },
      }),
      images: [new File(['img'], 'photo.jpg', { type: 'image/jpeg' })],
      serialPhoto: new File(['serial'], 'serial.jpg', { type: 'image/jpeg' }),
      licencePhoto: new File(['lic'], 'licence.jpg', { type: 'image/jpeg' }),
      previewResult: { decision: 'APPROVE' },
      auditResult: { decision: 'APPROVE' },
      video: new File(['vid'], 'clip.mp4', { type: 'video/mp4' }),
      previewImageUrl: 'blob:http://localhost/abc',
    };
    const built = buildSellDraftPayload(input);
    const encoded = JSON.stringify(built);

    expect(encoded).not.toContain('base64');
    expect(encoded).not.toContain('data:image');
    expect(encoded).not.toContain('photo.jpg');
    expect(encoded).not.toContain('previewResult');
    expect(encoded).not.toContain('auditResult');
    expect(encoded).not.toContain('blob:');
    expect(Object.keys(built)).not.toContain('images');
    expect(Object.keys(built)).not.toContain('serialPhoto');
    // The seller's real values survive.
    expect(built.form.title).toBe('Test rifle');
    expect(built.attrValues).toEqual({ colour: 'Black', wood: true });
    expect(built.form.description).toBe('');
    // Explicit whitelist, not a spread: unknown keys never get through.
    expect(built).not.toHaveProperty('images');
    expect(built).not.toHaveProperty('video');
  });

  it('drops an unsupported listing type that no card could render or clear', () => {
    const built = buildSellDraftPayload({
      ...snapshot(),
      form: { ...snapshot().form, listingType: 'SWOP' },
    });
    expect(built.form.listingType).toBe('');
  });

  it('measures UTF-8 bytes, not characters', () => {
    const ascii = 'a'.repeat(9000);
    const accented = 'é'.repeat(9000);
    expect(measureSellDraftPayload({ v: accented })).toBeGreaterThan(
      measureSellDraftPayload({ v: ascii }),
    );
  });

  it('trims optional fields to fit the budget, then reports when it still cannot', () => {
    const large = buildSellDraftPayload({
      ...snapshot({
        plannedDealerWebsite: 'https://dealer.example/'.repeat(20),
        plannedDealerEmail: 'dealer@example.co.za',
        plannedDealerPhone: '0123456789',
        form: {
          ...snapshot().form,
          compareAtPriceZarCents: '999999',
        },
      }),
    });
    const fullBytes = measureSellDraftPayload(large);
    const tight = fitSellDraftPayload(large, fullBytes - 10);
    expect(tight.withinBudget).toBe(true);
    expect(tight.trimmed).toContain('plannedDealerWebsite');
    expect(tight.payload.plannedDealerWebsite).toBe('');
    expect(tight.payload.form.title).toBe('Test rifle');

    const impossible = fitSellDraftPayload(large, 50);
    expect(impossible.withinBudget).toBe(false);
    // The full payload is never mutated by the trims.
    expect(large.plannedDealerWebsite).not.toBe('');
  });

  it('restore coercion rejects a payload with no form and coerces partial shapes', () => {
    expect(normaliseSellDraftPayload(null)).toBeNull();
    expect(normaliseSellDraftPayload({ images: [] })).toBeNull();
    const restored = normaliseSellDraftPayload({
      form: { title: 'Hi', listingType: 'AUCTION' },
      shippingMethods: ['COURIER', 'BOGUS', 'COURIER'],
      activePanel: 9,
    });
    expect(restored).not.toBeNull();
    expect(restored!.form.title).toBe('Hi');
    expect(restored!.shippingMethods).toEqual(['COURIER']);
    expect(restored!.activePanel).toBe(1);
    expect(restored!.attrValues).toEqual({});
  });

  it('normalises staged media per kind in position order', () => {
    const media = normaliseDraftMedia({
      LISTING_IMAGE: [
        { id: 'b', kind: 'LISTING_IMAGE', url: 'https://x/b', position: 1 },
        { id: 'a', kind: 'LISTING_IMAGE', url: 'https://x/a', position: 0 },
        { id: '', url: 'https://x/bad', position: 2 },
      ],
      SERIAL_PROOF: [{ id: 's', kind: 'SERIAL_PROOF', url: 'https://x/s', position: 0 }],
    });
    expect(media.LISTING_IMAGE.map((m) => m.id)).toEqual(['a', 'b']);
    expect(media.SERIAL_PROOF).toHaveLength(1);
    expect(media.LICENCE_PROOF).toEqual([]);
  });
});

// ─────────────────────────── media helpers ──────────────────────────
describe('staged photo helpers', () => {
  const a = { name: 'a' };
  const b = { name: 'b' };
  const c = { name: 'c' };
  const ids = new Map<unknown, string>([
    [a, 'id-a'],
    [b, 'id-b'],
    [c, 'id-c'],
  ]);
  const idFor = (file: unknown) => ids.get(file);

  it('orders staged ids in the seller’s current order', () => {
    expect(orderStagedIds([a, b, c], idFor)).toEqual(['id-a', 'id-b', 'id-c']);
    expect(orderStagedIds([c, a, b], idFor)).toEqual(['id-c', 'id-a', 'id-b']);
  });

  it('only reports a complete order when every current photo is staged', () => {
    expect(fullStagedOrder([a, b], idFor)).toEqual({
      ids: ['id-a', 'id-b'],
      complete: true,
    });
    const pending = { name: 'pending' };
    expect(fullStagedOrder([a, pending, b], (f) => ids.get(f))).toEqual({
      ids: ['id-a', 'id-b'],
      complete: false,
    });
  });

  it('reports removed/replaced photos whose staged media must be deleted', () => {
    expect(staleStagedEntries([a, c], ids)).toEqual([{ file: b, id: 'id-b' }]);
    expect(staleStagedEntries([a, b, c], ids)).toEqual([]);
  });

  it('formats relative time parts for the restored banner', () => {
    const now = Date.parse('2030-01-01T12:00:00.000Z');
    expect(relativeTimePart('2030-01-01T11:58:00.000Z', now)).toEqual({
      value: -2,
      unit: 'minute',
    });
    expect(relativeTimePart('2030-01-03T12:00:00.000Z', now)).toEqual({
      value: 2,
      unit: 'day',
    });
    expect(relativeTimePart('not-a-date', now)).toBeNull();
  });
});

// ─────────────────────────── API client ─────────────────────────────
describe('sell draft API', () => {
  it('PUT sends payload, step, schemaVersion and expectedRevision; parses the draft', async () => {
    const payload = buildSellDraftPayload(snapshot());
    const fetchMock = stubFetch(async (url, init) => {
      expect(url).toBe('http://api/listings/drafts/me');
      expect(init.method).toBe('PUT');
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      expect(body.schemaVersion).toBe(1);
      expect(body.step).toBe(2);
      expect(body.expectedRevision).toBe(7);
      expect((body.payload as SellDraftPayload).form.title).toBe('Test rifle');
      return jsonResponse({
        ...draftMeta,
        payload: body.payload,
        step: 2,
        revision: 8,
        media: {
          LISTING_IMAGE: [{ id: 'm1', kind: 'LISTING_IMAGE', url: 'https://x/1', position: 0 }],
          SERIAL_PROOF: [],
          LICENCE_PROOF: [],
        },
      });
    });
    const draft = await putSellDraft('tok', 'http://api', {
      payload,
      step: 2,
      expectedRevision: 7,
      keepalive: true,
    });
    expect(draft.id).toBe('draft-1');
    expect(draft.revision).toBe(8);
    expect(draft.media.LISTING_IMAGE[0].id).toBe('m1');
    expect((fetchMock.mock.calls[0][1] as RequestInit).keepalive).toBe(true);
  });

  it('surfaces 409 DRAFT_CONFLICT and 410 DRAFT_EXPIRED with their codes', async () => {
    stubFetch(async () =>
      jsonResponse({ code: 'DRAFT_CONFLICT', message: 'conflict' }, 409),
    );
    await expect(
      putSellDraft('tok', 'http://api', {
        payload: buildSellDraftPayload(snapshot()),
        step: 1,
        expectedRevision: 1,
      }),
    ).rejects.toMatchObject({ status: 409, code: 'DRAFT_CONFLICT' });

    stubFetch(async () =>
      jsonResponse({ code: 'DRAFT_EXPIRED', message: 'expired' }, 410),
    );
    const err = await putSellDraft('tok', 'http://api', {
      payload: buildSellDraftPayload(snapshot()),
      step: 1,
      expectedRevision: 1,
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SellDraftApiError);
    expect((err as SellDraftApiError).status).toBe(410);
    expect((err as SellDraftApiError).code).toBe('DRAFT_EXPIRED');
  });

  it('GET unwraps { draft } and returns null when there is none', async () => {
    stubFetch(async () => jsonResponse({ draft: null }));
    expect(await fetchSellDraft('tok', 'http://api')).toBeNull();

    stubFetch(async () =>
      jsonResponse({
        draft: {
          ...draftMeta,
          payload: snapshot(),
          step: 3,
          media: {
            LISTING_IMAGE: [{ id: 'm1', kind: 'LISTING_IMAGE', url: 'https://x/1', position: 0 }],
            SERIAL_PROOF: [],
            LICENCE_PROOF: [],
          },
        },
      }),
    );
    const draft = await fetchSellDraft('tok', 'http://api');
    expect(draft?.step).toBe(3);
    expect(draft?.media.LISTING_IMAGE).toHaveLength(1);
  });

  it('DELETE reports 503 (staged asset cleanup failed)', async () => {
    stubFetch(async () => jsonResponse({ message: 'storage down' }, 503));
    await expect(discardSellDraft('tok', 'http://api')).rejects.toMatchObject({
      status: 503,
    });
    stubFetch(async () => jsonResponse({ discarded: true }));
    await expect(discardSellDraft('tok', 'http://api')).resolves.toBeUndefined();
  });

  it('uploads multipart file + kind, deletes with 204 and orders with full ids', async () => {
    const uploads: FormData[] = [];
    stubFetch(async (url, init) => {
      if (url.endsWith('/listings/drafts/me/images')) {
        uploads.push(init.body as FormData);
        return jsonResponse({ id: 'img-1', kind: 'LISTING_IMAGE', url: 'https://x/1', position: 0 }, 201);
      }
      if (url.endsWith('/listings/drafts/me/images/order')) {
        expect(JSON.parse(String(init.body))).toEqual({
          kind: 'LISTING_IMAGE',
          ids: ['img-1', 'img-2'],
        });
        return jsonResponse([
          { id: 'img-1', kind: 'LISTING_IMAGE', url: 'https://x/1', position: 0 },
          { id: 'img-2', kind: 'LISTING_IMAGE', url: 'https://x/2', position: 1 },
        ]);
      }
      return new Response(null, { status: 204 });
    });

    const file = new File(['bytes'], 'photo.jpg', { type: 'image/jpeg' });
    const item = await uploadSellDraftImage('tok', 'http://api', file, 'LISTING_IMAGE');
    expect(item.id).toBe('img-1');
    expect(uploads[0].get('kind')).toBe('LISTING_IMAGE');
    expect((uploads[0].get('file') as File).name).toBe('photo.jpg');

    await expect(
      deleteSellDraftImage('tok', 'http://api', 'img-1'),
    ).resolves.toBeUndefined();
    const ordered = await orderSellDraftImages('tok', 'http://api', 'LISTING_IMAGE', [
      'img-1',
      'img-2',
    ]);
    expect(ordered.map((m) => m.id)).toEqual(['img-1', 'img-2']);
  });

  it('fetches a staged URL back into a File for the existing File-based flow', async () => {
    stubFetch(async () => ({
      ok: true,
      status: 200,
      blob: async () => new Blob(['img'], { type: 'image/jpeg' }),
    }) as unknown as Response);
    const file = await fetchStagedFile('https://res.cloudinary.com/x/one.jpg', 'photo-1.jpg');
    expect(file).toBeInstanceOf(File);
    expect(file.name).toBe('photo-1.jpg');
    expect(file.type).toBe('image/jpeg');
  });
});

// ─────────────────────────── hook ──────────────────────────────────
function makeHarness(overrides: Partial<UseSellDraftOptions> = {}) {
  const onRestore = vi.fn();
  const onError = vi.fn();
  const props = {
    current: {
      getToken: async () => 'token',
      apiUrl: 'http://api',
      enabled: true,
      restoreReady: true,
      canRestore: true,
      userEdited: () => false,
      snapshot: snapshot(),
      step: 1 as const,
      images: [] as File[],
      imageStatusFor: () => 'clear',
      mediaVersion: 0,
      serialPhoto: null,
      licencePhoto: null,
      onRestore,
      ...overrides,
    } as UseSellDraftOptions,
  };
  const view = renderHook(() => useSellDraft(props.current));
  const update = (patch: Partial<UseSellDraftOptions>) => {
    props.current = { ...props.current, ...patch };
    view.rerender();
  };
  return { view, props, update, onRestore, onError };
}

describe('useSellDraft', () => {
  it('restores payload + staged picture as a File without re-uploading, and does not PUT on load', async () => {
    const restoredPayload = buildSellDraftPayload({
      ...snapshot({
        form: { ...snapshot().form, title: 'Restored title' },
        activePanel: 2,
      }),
    });
    const calls: string[] = [];
    stubFetch(async (url, init) => {
      calls.push(`${init.method ?? 'GET'} ${url}`);
      if (url.endsWith('/listings/drafts/me')) {
        return jsonResponse({
          draft: {
            ...draftMeta,
            payload: restoredPayload,
            step: 2,
            media: {
              LISTING_IMAGE: [
                { id: 'img-1', kind: 'LISTING_IMAGE', url: 'https://img/one.jpg', position: 0 },
              ],
              SERIAL_PROOF: [],
              LICENCE_PROOF: [],
            },
          },
        });
      }
      if (url === 'https://img/one.jpg') {
        return {
          ok: true,
          status: 200,
          blob: async () => new Blob(['img'], { type: 'image/jpeg' }),
        } as unknown as Response;
      }
      throw new Error(`unexpected ${url}`);
    });
    // Mirror the page: onRestore applies the restored Files to picture state.
    const applied = vi.fn();
    const h = makeHarness({
      onRestore: (payload, media, step) => {
        applied(payload, media, step);
        h.update({
          images: media.listingImages,
          serialPhoto: media.serialProof,
          licencePhoto: media.licenceProof,
        });
      },
    });
    await waitFor(() => expect(applied).toHaveBeenCalledTimes(1));
    const [payload, media, step] = applied.mock.calls[0] as [
      SellDraftPayload,
      { listingImages: File[]; serialProof: File | null; licenceProof: File | null },
      number,
    ];
    expect(payload.form.title).toBe('Restored title');
    expect(media.listingImages).toHaveLength(1);
    expect(media.listingImages[0]).toBeInstanceOf(File);
    expect(step).toBe(2);
    await waitFor(() => expect(h.view.result.current.restored).not.toBeNull());
    expect(h.view.result.current.draftId).toBe('draft-1');
    // The staged File keeps its staged id — publish can send it without upload.
    expect(h.view.result.current.imageStateFor(media.listingImages[0])).toEqual({
      status: 'ready',
      id: 'img-1',
    });
    // Restoring must not immediately overwrite the draft it just read.
    expect(calls.some((c) => c.startsWith('PUT '))).toBe(false);
  });

  it('autosaves a debounced PUT after an edit and stops on 409 DRAFT_CONFLICT', async () => {
    let puts = 0;
    stubFetch(async (url, init) => {
      if (url.endsWith('/listings/drafts/me') && init.method === 'GET') {
        return jsonResponse({ draft: null });
      }
      if (url.endsWith('/listings/drafts/me') && init.method === 'PUT') {
        puts += 1;
        if (puts === 1) {
          return jsonResponse({
            ...draftMeta,
            payload: JSON.parse(String(init.body)).payload,
            step: 1,
          });
        }
        return jsonResponse({ code: 'DRAFT_CONFLICT', message: 'conflict' }, 409);
      }
      throw new Error(`unexpected ${init.method} ${url}`);
    });
    const h = makeHarness({ userEdited: () => true });
    await waitFor(() => expect(puts).toBe(0));
    // wait for the lookup to settle (GET) before editing
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    h.update({
      snapshot: snapshot({ form: { ...snapshot().form, title: 'First edit' } }),
    });
    await waitFor(() => expect(puts).toBe(1), { timeout: 2500 });
    await waitFor(() => expect(h.view.result.current.saveState).toBe('saved'));

    h.update({
      snapshot: snapshot({ form: { ...snapshot().form, title: 'Second edit' } }),
    });
    await waitFor(() => expect(h.view.result.current.conflict).toBe(true), {
      timeout: 2500,
    });
    expect(puts).toBe(2);

    // After a conflict no further PUT may overwrite the other tab's draft.
    h.update({
      snapshot: snapshot({ form: { ...snapshot().form, title: 'Third edit' } }),
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 950));
    });
    expect(puts).toBe(2);
  });

  it('flushes on pagehide with keepalive and a fresh token', async () => {
    let putInit: RequestInit | null = null;
    let getTokenCalls = 0;
    stubFetch(async (url, init) => {
      if (url.endsWith('/listings/drafts/me') && init.method === 'GET') {
        return jsonResponse({ draft: null });
      }
      if (url.endsWith('/listings/drafts/me') && init.method === 'PUT') {
        putInit = init;
        return jsonResponse({
          ...draftMeta,
          payload: JSON.parse(String(init.body)).payload,
          step: 1,
        });
      }
      throw new Error(`unexpected ${init.method} ${url}`);
    });
    const h = makeHarness({
      userEdited: () => true,
      getToken: async () => {
        getTokenCalls += 1;
        return 'token';
      },
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    h.update({
      snapshot: snapshot({ form: { ...snapshot().form, title: 'Flush me' } }),
    });
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    await waitFor(() => expect(putInit).not.toBeNull());
    expect((putInit as RequestInit | null)?.keepalive).toBe(true);
    expect(getTokenCalls).toBeGreaterThan(0);
  });

  it('clears draft state and shows the expired notice on 410', async () => {
    stubFetch(async (url, init) => {
      if (url.endsWith('/listings/drafts/me') && init.method === 'GET') {
        return jsonResponse({ draft: null });
      }
      if (url.endsWith('/listings/drafts/me') && init.method === 'PUT') {
        return jsonResponse({ code: 'DRAFT_EXPIRED', message: 'expired' }, 410);
      }
      throw new Error(`unexpected ${init.method} ${url}`);
    });
    const h = makeHarness({ userEdited: () => true });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    h.update({
      snapshot: snapshot({ form: { ...snapshot().form, title: 'Expired edit' } }),
    });
    await waitFor(() => expect(h.view.result.current.expired).toBe(true), {
      timeout: 2500,
    });
    expect(h.view.result.current.saveState).toBe('expired');
    expect(h.view.result.current.draftId).toBeNull();
    expect(h.view.result.current.hasDraft()).toBe(false);
  });

  it('discard keeps the draft on 503 and clears everything on success', async () => {
    let deleteStatus = 503;
    stubFetch(async (url, init) => {
      if (url.endsWith('/listings/drafts/me') && init.method === 'GET') {
        return jsonResponse({
          draft: {
            ...draftMeta,
            payload: buildSellDraftPayload(snapshot()),
            step: 1,
            media: { LISTING_IMAGE: [], SERIAL_PROOF: [], LICENCE_PROOF: [] },
          },
        });
      }
      if (url.endsWith('/listings/drafts/me') && init.method === 'DELETE') {
        return deleteStatus === 503
          ? jsonResponse({ message: 'storage failed' }, 503)
          : jsonResponse({ discarded: true });
      }
      throw new Error(`unexpected ${init.method} ${url}`);
    });
    const h = makeHarness();
    await waitFor(() => expect(h.view.result.current.restored).not.toBeNull());
    await act(async () => {
      expect(await h.view.result.current.discard()).toBe(false);
    });
    expect(h.view.result.current.discardError).not.toBeNull();
    // Draft state survives the failed cleanup so the seller can retry.
    expect(h.view.result.current.restored).not.toBeNull();
    expect(h.view.result.current.draftId).toBe('draft-1');

    deleteStatus = 200;
    await act(async () => {
      expect(await h.view.result.current.discard()).toBe(true);
    });
    expect(h.view.result.current.restored).toBeNull();
    expect(h.view.result.current.draftId).toBeNull();
    expect(h.view.result.current.discardError).toBeNull();
  });

  it('stages screened photos, persists reorder with the full id set and deletes removed media', async () => {
    const posts: string[] = [];
    const orders: string[][] = [];
    const deletes: string[] = [];
    stubFetch(async (url, init) => {
      if (url.endsWith('/listings/drafts/me') && init.method === 'GET') {
        return jsonResponse({ draft: null });
      }
      if (url.endsWith('/listings/drafts/me') && init.method === 'PUT') {
        return jsonResponse({
          ...draftMeta,
          payload: JSON.parse(String(init.body)).payload,
          step: 1,
        });
      }
      if (url.endsWith('/listings/drafts/me/images') && init.method === 'POST') {
        const fd = init.body as FormData;
        const file = fd.get('file') as File;
        posts.push(file.name);
        return jsonResponse(
          {
            id: `id-${file.name}`,
            kind: 'LISTING_IMAGE',
            url: `https://img/${file.name}`,
            position: posts.length - 1,
          },
          201,
        );
      }
      if (url.endsWith('/listings/drafts/me/images/order')) {
        orders.push((JSON.parse(String(init.body)) as { ids: string[] }).ids);
        return jsonResponse([]);
      }
      if (url.includes('/listings/drafts/me/images/') && init.method === 'DELETE') {
        deletes.push(url.split('/').pop() ?? '');
        return new Response(null, { status: 204 });
      }
      throw new Error(`unexpected ${init.method} ${url}`);
    });
    const f1 = new File(['1'], 'one.jpg', { type: 'image/jpeg' });
    const f2 = new File(['2'], 'two.jpg', { type: 'image/jpeg' });
    const h = makeHarness({ images: [f1, f2] });
    await waitFor(() => expect(posts).toHaveLength(2));
    await waitFor(() =>
      expect(h.view.result.current.imageStateFor(f1)).toEqual({
        status: 'ready',
        id: 'id-one.jpg',
      }),
    );
    await waitFor(() => expect(orders).toContainEqual(['id-one.jpg', 'id-two.jpg']));

    // Reorder: the FULL set is sent in the seller's new order.
    h.update({ images: [f2, f1] });
    await waitFor(() =>
      expect(orders).toContainEqual(['id-two.jpg', 'id-one.jpg']),
    );

    // Remove a photo: its staged media is deleted.
    h.update({ images: [f2] });
    await waitFor(() => expect(deletes).toContain('id-one.jpg'));
    expect(h.view.result.current.imageStateFor(f1)).toBeUndefined();
    // The remaining photo is still staged and ready (no re-upload).
    expect(posts).toHaveLength(2);
  });
});
