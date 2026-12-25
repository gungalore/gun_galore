/**
 * Pure helpers for the Admin Support listing report.
 *
 * Kept separate from the report component so the fallback formatters, status
 * tones and message-author resolution can be reasoned about (and tested)
 * without rendering anything. No helper here may use `||` against a numeric
 * value: 0, false and the empty string are real evidence and must stay
 * visible to the operator.
 */

import type { AdminTone } from '@/components/admin/admin-ui';
import { formatDuration, formatRandExact, formatWhen } from '@/lib/admin-api';
import type { AdminListingPersonRef, AdminListingThreadMessage } from './listing-report-types';

export const DASH = '—';

/* ── Labels ─────────────────────────────────────────────────────────── */

/**
 * `PENDING_REVIEW` → `Pending review`. Unknown enums still get a readable
 * shape; the raw value is never dropped. Null is an em dash.
 */
export function humanizeEnum(value: unknown): string {
  if (value === null || value === undefined) return DASH;
  if (typeof value !== 'string') return plainText(value);
  const trimmed = value.trim();
  if (!trimmed) return '(empty)';
  const spaced = trimmed.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1).toLowerCase();
}

/** `pickupPostalCode` → `Pickup postal code` (fallback labels only). */
export function humanizeKey(key: string): string {
  const spaced = key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim();
  if (!spaced) return key;
  const lower = spaced.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

/* ── Tone maps ──────────────────────────────────────────────────────── */

function toneFrom(
  map: Record<string, AdminTone>,
  value: unknown,
  fallback: AdminTone = 'muted',
): AdminTone {
  if (typeof value !== 'string') return fallback;
  return map[value.toUpperCase()] ?? fallback;
}

const LISTING_STATUS_TONES: Record<string, AdminTone> = {
  DRAFT: 'muted',
  PENDING_REVIEW: 'amber',
  ACTIVE: 'green',
  PAYMENT_PENDING: 'amber',
  SOLD: 'cyan',
  CANCELLED: 'red',
  EXPIRED: 'muted',
  ARCHIVED: 'muted',
};
export function listingStatusTone(status: unknown): AdminTone {
  return toneFrom(LISTING_STATUS_TONES, status);
}

const LISTING_TYPE_TONES: Record<string, AdminTone> = {
  BUY_NOW: 'cyan',
  AUCTION: 'purple',
  TAKE_A_SHOT: 'amber',
  SWOP: 'muted',
};
export function listingTypeTone(listingType: unknown): AdminTone {
  return toneFrom(LISTING_TYPE_TONES, listingType);
}

const OFFER_STATUS_TONES: Record<string, AdminTone> = {
  PENDING: 'amber',
  COUNTERED: 'purple',
  ACCEPTED: 'green',
  REJECTED: 'red',
  WITHDRAWN: 'muted',
  EXPIRED: 'muted',
  CONVERTED: 'cyan',
};
export function offerStatusTone(status: unknown): AdminTone {
  return toneFrom(OFFER_STATUS_TONES, status);
}

const PAYMENT_STATUS_TONES: Record<string, AdminTone> = {
  PENDING: 'amber',
  HELD: 'amber',
  PENDING_ADMIN_VERIFICATION: 'amber',
  RELEASED: 'green',
  DISPUTED: 'red',
  REFUNDED: 'purple',
  FAILED: 'red',
  CANCELLED: 'muted',
};
export function paymentStatusTone(status: unknown): AdminTone {
  return toneFrom(PAYMENT_STATUS_TONES, status);
}

const SHIPPING_STATUS_TONES: Record<string, AdminTone> = {
  PENDING: 'muted',
  COLLECTED: 'cyan',
  IN_TRANSIT: 'cyan',
  OUT_FOR_DELIVERY: 'cyan',
  READY_FOR_PICKUP: 'purple',
  DELIVERED: 'green',
  DELIVERY_FAILED: 'red',
  RETURNED: 'red',
};
export function shippingStatusTone(status: unknown): AdminTone {
  return toneFrom(SHIPPING_STATUS_TONES, status);
}

const KYC_TONES: Record<string, AdminTone> = {
  VERIFIED: 'green',
  PENDING: 'amber',
  UNDER_REVIEW: 'purple',
  REJECTED: 'red',
  NONE: 'muted',
};
export function kycTone(status: unknown): AdminTone {
  return toneFrom(KYC_TONES, status);
}

const VIDEO_STATUS_TONES: Record<string, AdminTone> = {
  APPROVED: 'green',
  PENDING_REVIEW: 'amber',
  REJECTED: 'red',
};
export function videoStatusTone(status: unknown): AdminTone {
  return toneFrom(VIDEO_STATUS_TONES, status);
}

const COMPLAINT_STATUS_TONES: Record<string, AdminTone> = {
  OPEN: 'amber',
  UNDER_REVIEW: 'cyan',
  AWAITING_USER: 'purple',
  RESOLVED: 'green',
  CLOSED: 'muted',
};
export function complaintStatusTone(status: unknown): AdminTone {
  return toneFrom(COMPLAINT_STATUS_TONES, status);
}

const CLAUDE_DECISION_TONES: Record<string, AdminTone> = {
  APPROVE: 'green',
  AUTO_FIX_AND_APPROVE: 'green',
  REJECT: 'red',
  HUMAN_REVIEW: 'amber',
};
export function claudeDecisionTone(decision: unknown): AdminTone {
  return toneFrom(CLAUDE_DECISION_TONES, decision);
}

const QUESTION_STATUS_TONES: Record<string, AdminTone> = {
  PENDING_MODERATION: 'amber',
  REJECTED_BY_MODERATION: 'red',
  AWAITING_SELLER_ANSWER: 'amber',
  AUTO_ANSWERED: 'cyan',
  ANSWERED_BY_SELLER: 'green',
  HIDDEN: 'muted',
};
export function questionStatusTone(status: unknown): AdminTone {
  return toneFrom(QUESTION_STATUS_TONES, status);
}

/* ── Formatting (null-safe, zero-safe) ─────────────────────────────── */

function plainText(value: unknown): string {
  if (value === null || value === undefined) return DASH;
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value);
  }
  return safeStringify(value);
}

/**
 * JSON with a circular-value guard. Strings are returned verbatim (the
 * report renders plain text, never HTML).
 */
export function safeStringify(value: unknown): string {
  if (value === null || value === undefined) return DASH;
  if (typeof value === 'string') return value === '' ? '(empty string)' : value;
  if (typeof value !== 'object') {
    try {
      return String(value);
    } catch {
      return '[unprintable value]';
    }
  }
  try {
    const json = JSON.stringify(
      value,
      (_key, nested: unknown) =>
        typeof nested === 'bigint' ? nested.toString() : nested,
      2,
    );
    return json ?? DASH;
  } catch {
    try {
      return String(value);
    } catch {
      return '[unprintable value]';
    }
  }
}

/** ISO timestamp → Warden's en-ZA / Johannesburg display; null stays a dash. */
export function whenOrDash(value: unknown): string {
  if (typeof value === 'string' || value instanceof Date) return formatWhen(value);
  return DASH;
}

/** ZAR cents → exact rand amount. 0 is `R0.00`, never a dash. */
export function moneyOrDash(cents: unknown): string {
  if (typeof cents !== 'number' || !Number.isFinite(cents)) return DASH;
  return formatRandExact(cents);
}

/** Booleans in definition lists read Yes / No; a missing value is a dash. */
export function boolOrDash(value: unknown): string {
  if (value === true) return 'Yes';
  if (value === false) return 'No';
  return DASH;
}

export function numberOrDash(value: unknown): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DASH;
  return value.toLocaleString('en-ZA');
}

export function withUnit(value: unknown, unit: string): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DASH;
  return `${value.toLocaleString('en-ZA')} ${unit}`;
}

export function durationOrDash(seconds: unknown): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds)) return DASH;
  return formatDuration(seconds);
}

/** Claude confidence is stored 0..1; a value already expressed as % is kept. */
export function confidenceLabel(value: unknown): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DASH;
  if (value >= 0 && value <= 1) return `${Math.round(value * 100)}%`;
  return `${value}%`;
}

export function dimensionsLabel(width: unknown, height: unknown): string {
  const w = typeof width === 'number' && Number.isFinite(width) ? width : null;
  const h = typeof height === 'number' && Number.isFinite(height) ? height : null;
  if (w === null && h === null) return DASH;
  if (w !== null && h !== null) return `${w.toLocaleString('en-ZA')} × ${h.toLocaleString('en-ZA')} px`;
  return `${(w ?? h)!.toLocaleString('en-ZA')} px`;
}

/**
 * Arrays in definition lists: `(none)` makes an empty collection explicit;
 * badges (shipping methods, species, reasons) are humanized.
 */
export function listOrDash(value: unknown, humanize = true): string {
  if (Array.isArray(value)) {
    if (value.length === 0) return '(none)';
    return value
      .map((item) =>
        typeof item === 'string' && humanize ? humanizeEnum(item) : plainText(item),
      )
      .join(', ');
  }
  if (typeof value === 'string') return humanize ? humanizeEnum(value) : value;
  if (value === null || value === undefined) return DASH;
  return humanize ? humanizeEnum(value) : plainText(value);
}

/** Audit values are shown as JSON when structured and as raw text otherwise. */
export function auditValueText(value: unknown): string {
  if (value === null || value === undefined) return DASH;
  if (typeof value === 'string') {
    if (value === '') return '(empty string)';
    const trimmed = value.trim();
    const looksStructured =
      (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
      (trimmed.startsWith('[') && trimmed.endsWith(']'));
    if (looksStructured) {
      try {
        return JSON.stringify(JSON.parse(trimmed), null, 2);
      } catch {
        return value;
      }
    }
    return value;
  }
  return safeStringify(value);
}

/* ── Safe URLs and media ───────────────────────────────────────────── */

/**
 * Only http(s) and site-relative URLs may become `href` / `src`. Evidence
 * rows are admin-only and might conceivably carry a hand-edited value, so a
 * `javascript:` or `data:` URL must render its fallback row instead.
 */
export function safeMediaUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const url = value.trim();
  if (!url || url.length > 2048) return null;
  if (/\s/.test(url)) return null;
  if (url.startsWith('/') && !url.startsWith('//')) return url;
  if (/^https?:\/\//i.test(url)) return url;
  return null;
}

/* ── Category attributes ───────────────────────────────────────────── */

/**
 * Category attributes arrive as JSON. Every key is rendered generically —
 * labels come from known category metadata nowhere, so the stored key is the
 * label. A JSON-encoded string is decoded when possible.
 */
export function attributeEntries(attributes: unknown): Array<{ key: string; value: unknown }> {
  if (attributes === null || attributes === undefined) return [];
  let value: unknown = attributes;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return [{ key: 'attributes', value: attributes }];
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        value = JSON.parse(trimmed);
      } catch {
        return [{ key: 'attributes', value: attributes }];
      }
    } else {
      return [{ key: 'attributes', value: attributes }];
    }
  }
  if (Array.isArray(value)) {
    return value.map((item, index) => ({ key: `[${index}]`, value: item }));
  }
  if (value !== null && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>).map(([key, item]) => ({
      key,
      value: item,
    }));
  }
  return [{ key: 'attributes', value }];
}

/* ── Conversations ─────────────────────────────────────────────────── */

/** Oldest first, with the id as a stable tiebreaker. */
export function orderedMessages<T extends { createdAt?: string | null; id?: string }>(
  messages: T[] | null | undefined,
): T[] {
  const list = Array.isArray(messages) ? [...messages] : [];
  return list.sort((a, b) => {
    const at = a.createdAt ? new Date(a.createdAt).getTime() : NaN;
    const bt = b.createdAt ? new Date(b.createdAt).getTime() : NaN;
    const av = Number.isFinite(at) ? at : 0;
    const bv = Number.isFinite(bt) ? bt : 0;
    if (av !== bv) return av - bv;
    return (a.id ?? '').localeCompare(b.id ?? '');
  });
}

export interface MessageAuthor {
  role: 'Seller' | 'Buyer' | 'Member';
  tone: AdminTone;
  username: string | null;
  personId: string | null;
}

/**
 * Resolve a message's display role from the thread's participants. The
 * backend resolves legacy senders outside buyer/seller to `Member` rather
 * than mislabelling them.
 */
export function resolveMessageAuthor(args: {
  senderId?: string | null;
  sender?: Pick<AdminListingPersonRef, 'id' | 'username'> | null;
  buyer?: Pick<AdminListingPersonRef, 'id' | 'username'> | null;
  seller?: Pick<AdminListingPersonRef, 'id' | 'username'> | null;
}): MessageAuthor {
  const { senderId, sender, buyer, seller } = args;
  const effectiveSenderId = senderId ?? sender?.id ?? null;
  const matches = (party?: Pick<AdminListingPersonRef, 'id' | 'username'> | null) => {
    if (!party) return false;
    if (party.id && effectiveSenderId && party.id === effectiveSenderId) return true;
    return Boolean(party.id && sender?.id && party.id === sender.id);
  };

  if (matches(seller)) {
    return {
      role: 'Seller',
      tone: 'green',
      username: sender?.username ?? seller?.username ?? null,
      personId: seller?.id ?? sender?.id ?? effectiveSenderId,
    };
  }
  if (matches(buyer)) {
    return {
      role: 'Buyer',
      tone: 'cyan',
      username: sender?.username ?? buyer?.username ?? null,
      personId: buyer?.id ?? sender?.id ?? effectiveSenderId,
    };
  }
  return {
    role: 'Member',
    tone: 'muted',
    username: sender?.username ?? null,
    personId: sender?.id ?? effectiveSenderId,
  };
}

export function messageSender(
  message: AdminListingThreadMessage,
): Pick<AdminListingPersonRef, 'id' | 'username'> | null {
  if (!message.sender) return null;
  return { id: message.sender.id ?? null, username: message.sender.username ?? null };
}

/* ── Loose listing extras ──────────────────────────────────────────── */

/**
 * Every listing field the report renders explicitly somewhere (overview,
 * compliance, moderation, conditional experience/dealer panels). Anything
 * else that the API adds later falls through to the "Other retained fields"
 * block with a key-derived label and the generic formatter.
 */
export const LISTING_KEYS_DISPLAYED: ReadonlySet<string> = new Set([
  // Identity / item
  'id',
  'referenceNumber',
  'title',
  'description',
  'listingType',
  'status',
  'condition',
  'categoryId',
  'sellerId',
  'make',
  'model',
  'calibre',
  'publicVisible',
  // Pricing, auction, inventory
  'price',
  'sellerAskCents',
  'compareAtPriceZarCents',
  'reservePrice',
  'currentBid',
  'currentBidderId',
  'buyNowPrice',
  'startTime',
  'endTime',
  'durationDays',
  'bidCount',
  'reserveMet',
  'isFeatured',
  'acceptsOffers',
  'autoAcceptThreshold',
  'autoDeclineThreshold',
  'declaredValueCents',
  'trackInventory',
  'quantityAvailable',
  'quantityReserved',
  'passFeeToBuyer',
  'isDealListing',
  // Delivery, pickup, parcel
  'shippingMethods',
  'province',
  'pickupProvince',
  'publicLocality',
  'collectionOnly',
  'privateArrangeConsentAt',
  'sharePickupAddress',
  'pickupBuilding',
  'pickupStreet',
  'pickupAddress2',
  'pickupSuburb',
  'pickupCity',
  'pickupPostalCode',
  'pickupLat',
  'pickupLng',
  'weightGrams',
  'lengthCm',
  'widthCm',
  'heightCm',
  // Nominated dealer
  'plannedDealerLocation',
  'plannedDealerName',
  'plannedDealerProvince',
  'plannedDealerArea',
  'plannedDealerPlaceId',
  'plannedDealerLat',
  'plannedDealerLng',
  'plannedDealerAddress',
  'plannedDealerPhone',
  'plannedDealerWebsite',
  'plannedDealerEmail',
  // Firearm / licence / compliance
  'isFirearm',
  'firearmType',
  'serialNumber',
  'licenceHolderName',
  'licenceExpiresAt',
  'licenceExpiryWarnedAt',
  'serialPhotoUrl',
  'licencePhotoUrl',
  'requiresPapers',
  'papersAttestedAt',
  'testedWorkingAttestedAt',
  // Lifecycle
  'createdAt',
  'updatedAt',
  'listedAt',
  'lastRenewedAt',
  'renewalNudgedAt',
  'expiresAt',
  'endedAt',
  'soldAt',
  'archivedAt',
  'mediaPurgedAt',
  'priceDropNotifiedAt',
  'endingSoonNotifiedAt',
  'winnerRemindedAt',
  'auctionSettledAt',
  'winnerStruckAt',
  // Experience / supplier
  'isExperience',
  'experienceType',
  'eventStartDate',
  'eventEndDate',
  'eventProvince',
  'locationText',
  'capacitySlots',
  'durationText',
  'speciesList',
  'whatsIncluded',
  'rifleProvided',
  'supplierRegistrationNumber',
  'supplierRegistrationDocUrl',
  'supplierInsuranceUrl',
  'supplierAttestedAt',
  'supplierDocReviewStatus',
  'supplierDocReviewScore',
  'supplierDocReviewFindings',
  'supplierDocReviewedAt',
  // Moderation
  'claudeDecision',
  'claudeConfidence',
  'claudeReasons',
  'claudeReviewedAt',
  'claudeOriginalDescription',
  'claudeAutoFixApplied',
  'adminReviewedById',
  'adminReviewedAt',
  'adminOverrideReason',
]);

/** Relations / metadata that are rendered elsewhere (or are not scalar data). */
const LISTING_RELATION_KEYS: ReadonlySet<string> = new Set([
  'seller',
  'category',
  'images',
  'video',
  '_count',
  'attributes',
  'currentBidder',
  'inquiries',
  'faqEntries',
  'transactions',
  'offers',
  'bids',
  'watchers',
  'wishlistedBy',
  'questions',
  'orderLineItems',
  'checkoutHolds',
  'posts',
  'feedAds',
  'swapProposals',
  'swapProposalsOffered',
  'valuationOutcome',
]);

/**
 * Scalar-ish fields the report does not yet know by name. Kept as a pure
 * function so a contract change shows up in a test rather than silently
 * vanishing from the screen.
 */
export function extraListingFields(
  listing: Record<string, unknown>,
): Array<{ key: string; value: unknown }> {
  return Object.entries(listing)
    .filter(([key]) => !LISTING_KEYS_DISPLAYED.has(key) && !LISTING_RELATION_KEYS.has(key))
    .map(([key, value]) => ({ key, value }));
}

/** True when a listing deserves the experience/supplier panel. */
export function hasExperienceDetails(listing: Record<string, unknown>): boolean {
  if (listing.isExperience === true) return true;
  const keys = [
    'experienceType',
    'eventStartDate',
    'eventEndDate',
    'eventProvince',
    'locationText',
    'capacitySlots',
    'durationText',
    'whatsIncluded',
    'supplierRegistrationNumber',
    'supplierRegistrationDocUrl',
    'supplierInsuranceUrl',
    'supplierAttestedAt',
    'supplierDocReviewStatus',
    'supplierDocReviewScore',
    'supplierDocReviewFindings',
    'supplierDocReviewedAt',
  ];
  if (
    Array.isArray(listing.speciesList)
      ? (listing.speciesList as unknown[]).length > 0
      : listing.speciesList !== null && listing.speciesList !== undefined
  ) {
    return true;
  }
  if (listing.rifleProvided === true) return true;
  return keys.some((key) => listing[key] !== null && listing[key] !== undefined);
}

/** True when a listing deserves the nominated-dealer panel. */
export function hasDealerDetails(listing: Record<string, unknown>): boolean {
  if (listing.isFirearm === true) return true;
  const keys = [
    'plannedDealerLocation',
    'plannedDealerName',
    'plannedDealerProvince',
    'plannedDealerArea',
    'plannedDealerPlaceId',
    'plannedDealerLat',
    'plannedDealerLng',
    'plannedDealerAddress',
    'plannedDealerPhone',
    'plannedDealerWebsite',
    'plannedDealerEmail',
  ];
  return keys.some((key) => listing[key] !== null && listing[key] !== undefined);
}
