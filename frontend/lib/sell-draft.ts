// ────────────────────────────────────────────────────────────────────
// SELL-FORM SERVER DRAFT — payload shape, serialisation and budget.
//
// The Sell wizard is mirrored to an authenticated, expiring server draft
// (GET/PUT /listings/drafts/me). This module is the PURE half of that feature:
// the whitelist that decides what leaves the page, the budget guard, the
// coercion used when a draft comes back on reload, and the small helpers that
// keep staged photo order/removal honest. It has no React and no network so it
// can be exercised directly by the spec.
//
// ⚠️ WHAT NEVER TRAVELS: File / Blob objects, base64 or data: URLs, object
// URLs, preview results and moderation audits. Files are staged separately via
// POST /listings/drafts/me/images and referenced by id — never embedded. The
// payload is built from an explicit whitelist (not by spreading the caller's
// object), so a new piece of page state cannot leak into a draft by accident.
// ────────────────────────────────────────────────────────────────────

export const SELL_DRAFT_SCHEMA_VERSION = 1;

/** Debounce before an edit is written to the server draft. */
export const SELL_DRAFT_AUTOSAVE_MS = 800;

/**
 * The server caps the JSON payload at 64KB. We measure UTF-8 bytes of the
 * serialised payload so multi-byte Afrikaans text cannot smuggle a form past
 * the limit, and keep the same number here as the client-side budget.
 */
export const SELL_DRAFT_PAYLOAD_BUDGET = 64 * 1024;

export type SellDraftKind = 'LISTING_IMAGE' | 'SERIAL_PROOF' | 'LICENCE_PROOF';

export const SELL_DRAFT_KINDS: readonly SellDraftKind[] = [
  'LISTING_IMAGE',
  'SERIAL_PROOF',
  'LICENCE_PROOF',
];

export interface SellDraftFormState {
  title: string;
  description: string;
  price: string;
  compareAtPriceZarCents: string;
  listingType: string;
  categoryId: string;
  condition: string;
  province: string;
  passFeeToBuyer: boolean;
  autoAcceptThreshold: string;
  autoDeclineThreshold: string;
  durationDays: string;
  reservePrice: string;
  offerBuyNow: boolean;
  buyNowPrice: string;
}

export interface SellDraftPickupAddress {
  building: string;
  street: string;
  address2: string;
  suburb: string;
  city: string;
  postalCode: string;
  province: string;
}

export interface SellDraftParcel {
  weightKg: string;
  lengthCm: string;
  widthCm: string;
  heightCm: string;
}

/**
 * Everything a reload needs to rebuild the Sell form's state. Deliberately
 * flat and mirrored by the page's own state names so restore is a plain
 * assignment, not a translation layer that can drift.
 */
export interface SellDraftSnapshot {
  form: SellDraftFormState;
  attrValues: Record<string, string | boolean>;
  shippingMethods: string[];
  paConsent: boolean;
  sharePickupAddress: boolean;
  plannedDealerName: string;
  plannedDealerProvince: string;
  plannedDealerArea: string;
  plannedDealerAddress: string;
  plannedDealerPlaceId: string;
  plannedDealerLat: number | null;
  plannedDealerLng: number | null;
  plannedDealerPhone: string;
  plannedDealerWebsite: string;
  plannedDealerEmail: string;
  dealerManual: boolean;
  pickupAddress: SellDraftPickupAddress;
  pickupLat: number | null;
  pickupLng: number | null;
  makePickupDefault: boolean;
  parcel: SellDraftParcel;
  parcelConfirmed: boolean;
  stock: string;
  papersAttested: boolean;
  testedWorkingAttested: boolean;
  serialNumber: string;
  activePanel: 1 | 2 | 3 | 4;
}

export type SellDraftPayload = SellDraftSnapshot;

export interface SellDraftMediaItem {
  id: string;
  kind: SellDraftKind;
  url: string;
  position: number;
}

export type SellDraftMedia = Record<SellDraftKind, SellDraftMediaItem[]>;

export interface FitSellDraftResult {
  payload: SellDraftPayload;
  /** UTF-8 byte length of the payload that will be sent. */
  bytes: number;
  withinBudget: boolean;
  /** Dotted names of optional fields dropped to get back under budget. */
  trimmed: string[];
}

// ─────────────────────────── coercion ────────────────────────────────

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/**
 * A value that is a serialised image (or any base64 data URL) must never ride
 * in a draft. Nothing legitimate in this form starts with `data:...;base64,`,
 * so such a value is treated as an accidental File/string mix-up and blanked.
 */
function looksLikeDataUrl(value: string): boolean {
  return /^data:[\w.+-]+\/[\w.+-]+(?:;[^,]*)?;base64,/i.test(value.trim());
}

function text(v: unknown, maxLength: number): string {
  if (typeof v !== 'string') return '';
  if (looksLikeDataUrl(v)) return '';
  return v.slice(0, maxLength);
}

function bool(v: unknown): boolean {
  return v === true;
}

function numberOrNull(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function clampStep(v: unknown, fallback: 1 | 2 | 3 | 4 = 1): 1 | 2 | 3 | 4 {
  const n = typeof v === 'number' ? Math.round(v) : Number(v);
  if (n === 1 || n === 2 || n === 3 || n === 4) return n;
  return fallback;
}

const ATTR_KEY_MAX = 100;
const ATTR_VALUE_MAX = 2000;

function attrValues(v: unknown): Record<string, string | boolean> {
  if (!isRecord(v)) return {};
  const out: Record<string, string | boolean> = {};
  for (const [rawKey, rawValue] of Object.entries(v)) {
    const key = rawKey.slice(0, ATTR_KEY_MAX);
    if (!key) continue;
    if (typeof rawValue === 'boolean') {
      out[key] = rawValue;
    } else if (typeof rawValue === 'string') {
      if (looksLikeDataUrl(rawValue)) continue;
      out[key] = rawValue.slice(0, ATTR_VALUE_MAX);
    }
  }
  return out;
}

const KNOWN_SHIPPING_METHODS = new Set([
  'COURIER',
  'DEALER_TRANSFER',
  'PRIVATE_ARRANGE',
  'COLLECTION',
  'ON_SITE_SERVICE',
]);

function shippingMethods(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of v) {
    if (typeof raw !== 'string' || !KNOWN_SHIPPING_METHODS.has(raw)) continue;
    if (seen.has(raw)) continue;
    seen.add(raw);
    out.push(raw);
  }
  return out;
}

function formState(v: unknown): SellDraftFormState {
  const f = isRecord(v) ? v : {};
  const listingType = text(f.listingType, 40);
  return {
    title: text(f.title, 200),
    description: text(f.description, 5000),
    price: text(f.price, 40),
    compareAtPriceZarCents: text(f.compareAtPriceZarCents, 40),
    // Only modes the Step-3 cards can render. A stale unsupported value
    // restored into state would be a selected-but-invisible mode the seller
    // could never clear.
    listingType:
      listingType === 'BUY_NOW' || listingType === 'AUCTION' ? listingType : '',
    categoryId: text(f.categoryId, 100),
    condition: text(f.condition, 40),
    province: text(f.province, 40),
    passFeeToBuyer: bool(f.passFeeToBuyer),
    autoAcceptThreshold: text(f.autoAcceptThreshold, 40),
    autoDeclineThreshold: text(f.autoDeclineThreshold, 40),
    durationDays: text(f.durationDays, 20),
    reservePrice: text(f.reservePrice, 40),
    offerBuyNow: bool(f.offerBuyNow),
    buyNowPrice: text(f.buyNowPrice, 40),
  };
}

function pickupAddressState(v: unknown): SellDraftPickupAddress {
  const a = isRecord(v) ? v : {};
  return {
    building: text(a.building, 200),
    street: text(a.street, 300),
    address2: text(a.address2, 300),
    suburb: text(a.suburb, 200),
    city: text(a.city, 200),
    postalCode: text(a.postalCode, 20),
    province: text(a.province, 40),
  };
}

function parcelState(v: unknown): SellDraftParcel {
  const p = isRecord(v) ? v : {};
  return {
    weightKg: text(p.weightKg, 20),
    lengthCm: text(p.lengthCm, 20),
    widthCm: text(p.widthCm, 20),
    heightCm: text(p.heightCm, 20),
  };
}

// ─────────────────────────── whitelist build ─────────────────────────

/**
 * Build the only object shape the draft endpoint will ever receive.
 *
 * ⚠️ EXPLICIT WHITELIST. Every field is read by name from the input; unknown
 * keys (images, video, serialPhoto, licencePhoto, previewResult, auditResult,
 * data URLs, …) are simply never read. `buildSellDraftPayload` is also the
 * coercion used for a server draft coming back, so a truncated/hostile value
 * cannot crash restore.
 */
export function buildSellDraftPayload(input: unknown): SellDraftPayload {
  const src = isRecord(input) ? input : {};
  return {
    form: formState(src.form),
    attrValues: attrValues(src.attrValues),
    shippingMethods: shippingMethods(src.shippingMethods),
    paConsent: bool(src.paConsent),
    sharePickupAddress: bool(src.sharePickupAddress),
    plannedDealerName: text(src.plannedDealerName, 200),
    plannedDealerProvince: text(src.plannedDealerProvince, 60),
    plannedDealerArea: text(src.plannedDealerArea, 120),
    plannedDealerAddress: text(src.plannedDealerAddress, 300),
    plannedDealerPlaceId: text(src.plannedDealerPlaceId, 200),
    plannedDealerLat: numberOrNull(src.plannedDealerLat),
    plannedDealerLng: numberOrNull(src.plannedDealerLng),
    plannedDealerPhone: text(src.plannedDealerPhone, 40),
    plannedDealerWebsite: text(src.plannedDealerWebsite, 300),
    plannedDealerEmail: text(src.plannedDealerEmail, 200),
    dealerManual: bool(src.dealerManual),
    pickupAddress: pickupAddressState(src.pickupAddress),
    pickupLat: numberOrNull(src.pickupLat),
    pickupLng: numberOrNull(src.pickupLng),
    makePickupDefault: bool(src.makePickupDefault),
    parcel: parcelState(src.parcel),
    parcelConfirmed: bool(src.parcelConfirmed),
    stock: text(src.stock, 20),
    papersAttested: bool(src.papersAttested),
    testedWorkingAttested: bool(src.testedWorkingAttested),
    serialNumber: text(src.serialNumber, 60),
    activePanel: clampStep(src.activePanel),
  };
}

/**
 * Shape check for a restored payload. A payload with no `form` object is not
 * a draft this code wrote — refuse it rather than restoring defaults over a
 * form the seller may still be looking at.
 */
export function normaliseSellDraftPayload(
  raw: unknown,
): SellDraftPayload | null {
  if (!isRecord(raw) || !isRecord(raw.form)) return null;
  return buildSellDraftPayload(raw);
}

/** Byte length of the JSON payload the server will receive. */
export function measureSellDraftPayload(payload: unknown): number {
  return new TextEncoder().encode(JSON.stringify(payload)).length;
}

// Optional fields dropped, in this order, only when the payload is over
// budget. None of them blocks a reload from rebuilding the form; the dealer
// contact details are re-resolved from Google Places (or re-typed) and the
// retired/legacy pricing fields are not needed for a new listing.
const TRIM_ORDER: Array<{
  path: string;
  apply: (payload: SellDraftPayload) => SellDraftPayload;
}> = [
  {
    path: 'plannedDealerWebsite',
    apply: (p) => (p.plannedDealerWebsite ? { ...p, plannedDealerWebsite: '' } : p),
  },
  {
    path: 'plannedDealerEmail',
    apply: (p) => (p.plannedDealerEmail ? { ...p, plannedDealerEmail: '' } : p),
  },
  {
    path: 'plannedDealerPhone',
    apply: (p) => (p.plannedDealerPhone ? { ...p, plannedDealerPhone: '' } : p),
  },
  {
    path: 'form.compareAtPriceZarCents',
    apply: (p) =>
      p.form.compareAtPriceZarCents
        ? { ...p, form: { ...p.form, compareAtPriceZarCents: '' } }
        : p,
  },
  {
    path: 'form.buyNowPrice',
    apply: (p) =>
      p.form.buyNowPrice ? { ...p, form: { ...p.form, buyNowPrice: '' } } : p,
  },
  {
    path: 'form.offerBuyNow',
    apply: (p) =>
      p.form.offerBuyNow
        ? { ...p, form: { ...p.form, offerBuyNow: false } }
        : p,
  },
  {
    path: 'form.passFeeToBuyer',
    apply: (p) =>
      p.form.passFeeToBuyer
        ? { ...p, form: { ...p.form, passFeeToBuyer: false } }
        : p,
  },
];

/**
 * Keep the payload inside the server's 64KB ceiling. Normal Sell forms are a
 * handful of KB; this only bites when a seller has pasted an enormous amount
 * of text into free-text fields. Optional fields are dropped one at a time and
 * reported; if the payload is STILL too large, `withinBudget: false` is
 * returned so the caller can stop and tell the seller instead of sending a
 * request the server will reject.
 */
export function fitSellDraftPayload(
  payload: SellDraftPayload,
  budget: number = SELL_DRAFT_PAYLOAD_BUDGET,
): FitSellDraftResult {
  let candidate: SellDraftPayload = {
    ...payload,
    form: { ...payload.form },
  };
  const trimmed: string[] = [];
  let bytes = measureSellDraftPayload(candidate);
  for (const { path, apply } of TRIM_ORDER) {
    if (bytes <= budget) break;
    const next = apply(candidate);
    if (next === candidate) continue;
    candidate = next;
    trimmed.push(path);
    bytes = measureSellDraftPayload(candidate);
  }
  return {
    payload: candidate,
    bytes,
    withinBudget: bytes <= budget,
    trimmed,
  };
}

// ─────────────────────────── staged media helpers ─────────────────────

export function normaliseDraftMedia(raw: unknown): SellDraftMedia {
  const empty: SellDraftMedia = {
    LISTING_IMAGE: [],
    SERIAL_PROOF: [],
    LICENCE_PROOF: [],
  };
  if (!isRecord(raw)) return empty;
  for (const kind of SELL_DRAFT_KINDS) {
    const items = raw[kind];
    if (!Array.isArray(items)) continue;
    empty[kind] = items
      .flatMap((item): SellDraftMediaItem[] => {
        if (!isRecord(item)) return [];
        if (
          typeof item.id !== 'string' ||
          !item.id ||
          typeof item.url !== 'string' ||
          !item.url
        ) {
          return [];
        }
        const position =
          typeof item.position === 'number' && Number.isFinite(item.position)
            ? item.position
            : 0;
        return [{ id: item.id, kind, url: item.url, position }];
      })
      .sort((a, b) => a.position - b.position);
  }
  return empty;
}

/** Media of one kind, sorted by the server's position. */
export function mediaForKind(
  media: SellDraftMedia,
  kind: SellDraftKind,
): SellDraftMediaItem[] {
  return [...media[kind]].sort((a, b) => a.position - b.position);
}

/**
 * Staged ids in the seller's current photo order. Used by publish
 * (`stagedImageIds`) and by the order endpoint, so the order the seller sees
 * is the order the listing gets.
 */
export function orderStagedIds(
  files: readonly unknown[],
  idFor: (file: unknown) => string | undefined,
): string[] {
  const ids: string[] = [];
  for (const file of files) {
    const id = idFor(file);
    if (id) ids.push(id);
  }
  return ids;
}

/**
 * The order endpoint requires the FULL set of staged ids for a kind. Publish
 * can still send a partial ordered list (e.g. a legacy local file that is not
 * staged yet) because it blocks on any unstaged photo first — but reordering
 * is only persisted once every current photo has a staged id.
 */
export function fullStagedOrder(
  files: readonly unknown[],
  idFor: (file: unknown) => string | undefined,
): { ids: string[]; complete: boolean } {
  const ids: string[] = [];
  let complete = files.length > 0;
  for (const file of files) {
    const id = idFor(file);
    if (!id) {
      complete = false;
      continue;
    }
    ids.push(id);
  }
  return { ids, complete };
}

/**
 * Entries in `staged` whose File is no longer in `files` — the photos the
 * seller removed/replaced, whose staged media must be deleted.
 */
export function staleStagedEntries(
  files: readonly unknown[],
  staged: ReadonlyMap<unknown, string>,
): Array<{ file: unknown; id: string }> {
  const keep = new Set(files);
  const removed: Array<{ file: unknown; id: string }> = [];
  for (const [file, id] of staged) {
    if (!keep.has(file)) removed.push({ file, id });
  }
  return removed;
}

// ─────────────────────────── relative time ────────────────────────────

export interface RelativeTimePart {
  value: number;
  unit: Intl.RelativeTimeFormatUnit;
}

const RELATIVE_UNITS: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ['day', 86_400_000],
  ['hour', 3_600_000],
  ['minute', 60_000],
  ['second', 1000],
];

/**
 * The largest whole unit for the gap between now and an ISO timestamp. The
 * caller formats it with Intl.RelativeTimeFormat in the page's locale, so the
 * restored banner says "saved 2 minutes ago · auto-deletes in 5 days".
 */
export function relativeTimePart(
  targetIso: string,
  nowMs: number = Date.now(),
): RelativeTimePart | null {
  const target = Date.parse(targetIso);
  if (!Number.isFinite(target)) return null;
  const diff = target - nowMs;
  const abs = Math.abs(diff);
  for (const [unit, size] of RELATIVE_UNITS) {
    if (abs >= size || unit === 'second') {
      return { value: Math.round(diff / size), unit };
    }
  }
  return null;
}

export function formatRelativeTime(
  targetIso: string,
  locale: string,
  nowMs: number = Date.now(),
): string | null {
  const part = relativeTimePart(targetIso, nowMs);
  if (!part) return null;
  try {
    return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(
      part.value,
      part.unit,
    );
  } catch {
    return null;
  }
}
