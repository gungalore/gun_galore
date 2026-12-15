// Shared constants and pure helpers for the community feed.
// See docs/design/community-feed/spec.md.

import { PostType } from '@prisma/client';

/**
 * The ONLY thing that makes an account "Official". The operator owns this
 * domain, so a domain match is the gate — but ⚠️ that domain must NOT have a
 * catch-all mailbox, or anyone could register `anything@alloutdoor.co.za`,
 * verify the OTP and inherit the exemption.
 */
export const FEED_OFFICIAL_EMAIL_DOMAIN = 'alloutdoor.co.za';

export const FEED_PAGE_DEFAULT = 20;
export const FEED_PAGE_MAX = 50;

export const FEED_MAX_TITLE = 140;
export const FEED_MAX_BODY = 5000;
export const FEED_MAX_COMMENT = 2000;
export const FEED_MAX_TAGS = 10;
export const FEED_MAX_TAG_LENGTH = 40;
export const FEED_MAX_IMAGES = 6;
/** One video per post, capped here (Cloudinary's free plan allows ~100 MB). */
export const FEED_MAX_VIDEO_BYTES = 64 * 1024 * 1024;
export const FEED_MAX_MUTES_PER_AXIS = 100;

// ───────────────────────────────────────────────────────────────────────────
// GPX routes. A route rides BESIDE the text/photos/video of a post (it is
// never mutually exclusive with them), and only the simplified, coordinate-only
// representation is stored — never the raw file. The parser in
// feed-route.parser.ts enforces these caps.
// ───────────────────────────────────────────────────────────────────────────

/** Upload cap for the raw .gpx text, before any parsing. */
export const FEED_MAX_ROUTE_BYTES = 10 * 1024 * 1024;
/** Cap on the SOURCE point count read from the GPX, before simplification. */
export const FEED_MAX_ROUTE_SOURCE_POINTS = 100_000;
/** Cap on stored points after Douglas–Peucker simplification. */
export const FEED_MAX_ROUTE_POINTS = 2_000;
export const FEED_MAX_ROUTE_SEGMENTS = 20;
/** A route shorter than this is a mis-drop, not a hike. */
export const FEED_MIN_ROUTE_METERS = 100;
/** Elevation samples kept for the feed's sparkline. */
export const FEED_ROUTE_PROFILE_SAMPLES = 80;

export const POST_TYPE_LABELS: Record<PostType, string> = {
  GENERAL: 'General & Community',
  MEMES_FUNNIES: 'Memes & Funnies',
  EDUCATIONAL: 'Educational',
  HIKING: 'Hiking',
  HUNTING: 'Hunting',
  FIREARMS_SHOOTING: 'Firearms & Shooting',
  RELOADING: 'Reloading',
  FISHING: 'Fishing',
  OVERLANDING_4X4: 'Overlanding & 4x4',
  CAMPING_BUSHCRAFT: 'Camping & Bushcraft',
  GEAR_REVIEWS: 'Gear & Reviews',
  QUESTIONS_ADVICE: 'Questions & Advice',
};

export const POST_TYPES = Object.keys(POST_TYPE_LABELS) as PostType[];

/**
 * The two broad post types that carry a category filter underneath them.
 * Everything else is itself the category.
 */
export const POST_TOPIC_PARENT_TYPES = [
  PostType.MEMES_FUNNIES,
  PostType.EDUCATIONAL,
] as const;

/**
 * Category filters available under either parent post type. They are the
 * ordinary topic post types (not the two parents themselves). Keep in step
 * with POST_TOPIC_ORDER in frontend/lib/post-types.ts.
 */
export const POST_TOPIC_TYPES = [
  PostType.GENERAL,
  PostType.HIKING,
  PostType.HUNTING,
  PostType.FIREARMS_SHOOTING,
  PostType.RELOADING,
  PostType.FISHING,
  PostType.OVERLANDING_4X4,
  PostType.CAMPING_BUSHCRAFT,
  PostType.GEAR_REVIEWS,
  PostType.QUESTIONS_ADVICE,
] as const;

export type PostTopic = (typeof POST_TOPIC_TYPES)[number];

export function isPostTopicParent(type: PostType | string): boolean {
  return (POST_TOPIC_PARENT_TYPES as readonly string[]).includes(type);
}

/**
 * A valid category filter for a parent type. Null for every other type, an
 * empty answer, or an unknown value. The route (DTO + this helper) means a
 * malformed client can never put a second parent type underneath a parent.
 */
export function normalisePostTopic(
  type: PostType,
  input: unknown,
): PostTopic | null {
  if (!isPostTopicParent(type) || typeof input !== 'string') return null;
  const value = input.trim().toUpperCase();
  return (POST_TOPIC_TYPES as readonly string[]).includes(value)
    ? (value as PostTopic)
    : null;
}

/**
 * The post types that may carry a GPX route. ⚠️ The frontend mirrors this list
 * (`ROUTE_CAPABLE_TYPES` in frontend/lib/post-types.ts); keep the two in step.
 */
export const ROUTE_CAPABLE_POST_TYPES = [
  PostType.HIKING,
  PostType.OVERLANDING_4X4,
  PostType.CAMPING_BUSHCRAFT,
] as const;

export function isRouteCapable(type: PostType | string): boolean {
  return (ROUTE_CAPABLE_POST_TYPES as readonly string[]).includes(type);
}

// ───────────────────────────────────────────────────────────────────────────
// Optional per-category "details" fields. These are the ONLY permitted values
// for the typed Post columns added in the add_post_structured_fields migration.
// The vocabulary lives here (not as DB enums) so it can grow without a
// migration; the frontend mirror is frontend/lib/post-fields.ts.
// ───────────────────────────────────────────────────────────────────────────

export const FEED_MAX_CHIPS = 8;
/** Max length of one chip value (species/flair). Arrays have no DB cap. */
export const FEED_MAX_CHIP_LENGTH = 32;
/** Max length of a single-select value. The six DB columns are VarChar(32). */
export const FEED_MAX_SINGLE_LENGTH = 32;

/**
 * Multi-select chip values per post type.
 *
 * ⚠️ SUGGESTION SEEDS ONLY (operator decision 2026-10-09). The member may type
 * any word; `normaliseChipList` normalises and caps, it does NOT drop values
 * that are missing here. The composer's autocomplete draws from the richer
 * frontend list in `frontend/lib/post-vocab.ts`; this seed is kept as the
 * backend's record of the canonical slugs and for existing tests.
 */
export const POST_CHIP_VOCAB: Partial<
  Record<PostType, { flair?: readonly string[]; species?: readonly string[] }>
> = {
  GENERAL: {
    flair: ['meetup', 'announcement', 'photo', 'news', 'discussion'],
  },
  HUNTING: {
    species: [
      'blesbok',
      'springbok',
      'impala',
      'kudu',
      'warthog',
      'gemsbok',
      'blue-wildebeest',
      'black-wildebeest',
      'zebra',
      'bushbuck',
      'eland',
      'common-duiker',
      'steenbok',
      'nyala',
      'sable',
      'reedbuck',
      'waterbuck',
      'buffalo',
    ],
  },
  FIREARMS_SHOOTING: {
    flair: ['range', 'hunting', 'competition', 'maintenance'],
  },
  FISHING: {
    flair: ['lure', 'bait', 'fly', 'trolling', 'bottom'],
    species: [
      'bass',
      'carp',
      'trout',
      'tilapia',
      'yellowfish',
      'kurper',
      'barbel',
      'bream',
      'snoek',
      'yellowtail',
      'kob',
      'grunter',
      'tuna',
      'kingfish',
      'amberjack',
      'grouper',
      'sunfish',
      'dorado',
    ],
  },
  OVERLANDING_4X4: {
    flair: ['trail-report', 'recovery', 'passable', 'closed', 'fuel'],
  },
  CAMPING_BUSHCRAFT: {
    flair: ['water', 'toilets', 'firepit', 'none'],
  },
  QUESTIONS_ADVICE: {
    flair: ['setup', 'troubleshooting', 'legal', 'safety', 'local-advice'],
  },
};

/**
 * Single-select fixed-vocabulary fields per post type.
 *
 * ⚠️ SUGGESTION SEEDS ONLY (operator decision 2026-10-09) — see
 * `POST_CHIP_VOCAB` above. Kept as the canonical slug record; no longer
 * enforced on write.
 */
export const POST_SINGLE_VOCAB: Partial<
  Record<PostType, Partial<Record<PostSingleField, readonly string[]>>>
> = {
  FIREARMS_SHOOTING: {
    firearmType: ['rifle', 'shotgun', 'pistol', 'airgun', 'other'],
  },
  FISHING: {
    waterType: ['river', 'dam', 'estuary', 'nearshore', 'offshore'],
  },
  CAMPING_BUSHCRAFT: {
    siteType: ['campsite', 'wilderness', 'caravan', 'hut', 'other'],
  },
  GEAR_REVIEWS: {
    gearCategory: ['firearm', 'optic', 'ammo', 'camping', 'fishing', 'vehicle', 'other'],
    gearCondition: ['new', 'used', 'like-new'],
  },
  QUESTIONS_ADVICE: {
    context: ['at-range', 'in-field', 'at-home'],
  },
};

export type PostSingleField =
  | 'firearmType'
  | 'waterType'
  | 'siteType'
  | 'gearCategory'
  | 'gearCondition'
  | 'context';

export type PostNumericField =
  | 'bulletWeightGr'
  | 'powderChargeGr'
  | 'sizeCm'
  | 'shotDistanceM'
  | 'tripDays'
  | 'gearRating';

export const POST_NUMERIC_BOUNDS: Record<PostNumericField, { min: number; max: number }> = {
  bulletWeightGr: { min: 1, max: 2000 },
  powderChargeGr: { min: 1, max: 500 },
  sizeCm: { min: 1, max: 2000 },
  shotDistanceM: { min: 1, max: 5000 },
  tripDays: { min: 1, max: 365 },
  gearRating: { min: 1, max: 5 },
};

/**
 * Which detail fields each post type accepts. A field not listed for a type is
 * stripped before it is stored, so a client cannot smuggle, say, a calibre onto
 * a Fishing post. `occurredAt` is shared by every type.
 */
export const POST_DETAIL_FIELDS: Record<PostType, readonly string[]> = {
  GENERAL: ['flair', 'occurredAt'],
  MEMES_FUNNIES: ['occurredAt'],
  EDUCATIONAL: ['occurredAt'],
  HIKING: ['occurredAt'],
  HUNTING: ['species', 'calibre', 'shotDistanceM', 'occurredAt'],
  FIREARMS_SHOOTING: ['firearmType', 'calibre', 'firearmModel', 'flair', 'occurredAt'],
  RELOADING: ['calibre', 'bulletWeightGr', 'powderChargeGr', 'testResult', 'occurredAt'],
  FISHING: ['species', 'waterType', 'flair', 'sizeCm', 'occurredAt'],
  OVERLANDING_4X4: ['flair', 'tripDays', 'occurredAt'],
  CAMPING_BUSHCRAFT: ['siteType', 'flair', 'tripDays', 'occurredAt'],
  GEAR_REVIEWS: ['gearCategory', 'gearRating', 'gearCondition', 'occurredAt'],
  QUESTIONS_ADVICE: ['flair', 'context', 'occurredAt'],
};

/**
 * Normalise a chip list (species/flair). Free text is accepted: values are
 * lowercased, spaced to hyphens, deduped and capped by count and length. A
 * value is never dropped for being outside a vocabulary — see POST_CHIP_VOCAB.
 */
export function normaliseChipList(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const out: string[] = [];
  for (const raw of input) {
    if (typeof raw !== 'string') continue;
    const v = raw
      .trim()
      .toLowerCase()
      .replace(/\s+/g, '-')
      .slice(0, FEED_MAX_CHIP_LENGTH);
    if (!v) continue;
    if (!out.includes(v)) out.push(v);
    if (out.length >= FEED_MAX_CHIPS) break;
  }
  return out;
}

/** The single-select detail columns, used by `sanitisePostDetails`. */
export const POST_SINGLE_FIELDS: readonly PostSingleField[] = [
  'firearmType',
  'waterType',
  'siteType',
  'gearCategory',
  'gearCondition',
  'context',
];

/**
 * Normalise a single-select value. Free text is accepted: lowercased, spaced to
 * hyphens, capped at the column width. A value outside a vocabulary is kept.
 */
export function normaliseSingleValue(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const v = input
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .slice(0, FEED_MAX_SINGLE_LENGTH);
  return v || null;
}

/** Clamp a numeric detail field into its bound, or drop it when not a number. */
export function normaliseNumeric(input: unknown, field: PostNumericField): number | null {
  if (input === undefined || input === null || input === '') return null;
  const n = typeof input === 'number' ? input : Number(input);
  if (!Number.isFinite(n)) return null;
  const { min, max } = POST_NUMERIC_BOUNDS[field];
  return Math.min(max, Math.max(min, Math.round(n)));
}

/**
 * A serial number is never collected. `firearmModel` is model name only, so a
 * long digit run (5+) — the shape of a serial — is refused. Ordinary model
 * numbers (700, 1500, 1911) are short enough to pass.
 */
export const SERIAL_NUMBER_PATTERN = /\d{5,}/;

export function looksLikeSerial(value: string): boolean {
  return SERIAL_NUMBER_PATTERN.test(value);
}

/** The sanitised detail columns for a post, ready to store. */
export interface PostDetailsData {
  flair?: string[];
  species?: string[];
  occurredAt?: Date | null;
  calibre?: string | null;
  firearmType?: string | null;
  firearmModel?: string | null;
  bulletWeightGr?: number | null;
  powderChargeGr?: number | null;
  testResult?: string | null;
  waterType?: string | null;
  sizeCm?: number | null;
  shotDistanceM?: number | null;
  siteType?: string | null;
  tripDays?: number | null;
  gearCategory?: string | null;
  gearRating?: number | null;
  gearCondition?: string | null;
  context?: string | null;
}

function textOrNull(input: unknown, max: number): string | null {
  if (typeof input !== 'string') return null;
  const v = input.trim();
  return v ? v.slice(0, max) : null;
}

/**
 * Build the detail columns a post may carry, dropping anything not permitted
 * for `type`. Every field is optional — an empty result is the common case and
 * must never fail a post.
 */
export function sanitisePostDetails(
  input: Record<string, unknown>,
  type: PostType,
): PostDetailsData {
  const allowed = new Set(POST_DETAIL_FIELDS[type] ?? []);
  const out: PostDetailsData = {};
  // Only keys actually PRESENT in `input` are emitted. That keeps a create's
  // unspecified fields on their column defaults, and stops an edit from wiping
  // a field the client did not send.
  const given = (k: string) => input[k] !== undefined;

  // Chips + singles accept free text now; only the field/type gate is enforced.
  if (allowed.has('flair') && given('flair')) {
    out.flair = normaliseChipList(input.flair);
  }
  if (allowed.has('species') && given('species')) {
    out.species = normaliseChipList(input.species);
  }

  for (const field of POST_SINGLE_FIELDS) {
    if (!allowed.has(field) || !given(field)) continue;
    (out as Record<string, unknown>)[field] = normaliseSingleValue(input[field]);
  }

  const numerics: PostNumericField[] = [
    'bulletWeightGr',
    'powderChargeGr',
    'sizeCm',
    'shotDistanceM',
    'tripDays',
    'gearRating',
  ];
  for (const field of numerics) {
    if (!allowed.has(field) || !given(field)) continue;
    out[field] = normaliseNumeric(input[field], field);
  }

  if (allowed.has('calibre') && given('calibre')) out.calibre = textOrNull(input.calibre, 40);
  if (allowed.has('testResult') && given('testResult')) {
    out.testResult = textOrNull(input.testResult, 120);
  }
  if (allowed.has('firearmModel') && given('firearmModel')) {
    out.firearmModel = textOrNull(input.firearmModel, 60);
  }

  if (allowed.has('occurredAt') && given('occurredAt')) {
    const raw = input.occurredAt;
    if (typeof raw === 'string' && raw.trim()) {
      const d = new Date(raw);
      out.occurredAt = Number.isNaN(d.getTime()) ? null : d;
    } else {
      out.occurredAt = null;
    }
  }

  return out;
}

export function isOfficialEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return email.trim().toLowerCase().endsWith(`@${FEED_OFFICIAL_EMAIL_DOMAIN}`);
}

/**
 * Normalise author-supplied topic tags: lowercase, no leading '#', spaces to
 * hyphens, alphanumeric+hyphen only, deduped, capped. Anything invalid is
 * dropped rather than rejected — a stray tag must not lose the post.
 */
export function normaliseTags(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const out: string[] = [];
  for (const raw of input) {
    if (typeof raw !== 'string') continue;
    const t = raw
      .trim()
      .toLowerCase()
      .replace(/^#+/, '')
      .replace(/\s+/g, '-');
    if (!t || t.length > FEED_MAX_TAG_LENGTH) continue;
    if (!/^[a-z0-9][a-z0-9-]*$/.test(t)) continue;
    if (!out.includes(t)) out.push(t);
    if (out.length >= FEED_MAX_TAGS) break;
  }
  return out;
}

/** Normalise a mute list: lowercase, deduped, capped, no blanks. */
export function normaliseMuteList(input: unknown, cap = FEED_MAX_MUTES_PER_AXIS): string[] {
  if (!Array.isArray(input)) return [];
  const out: string[] = [];
  for (const raw of input) {
    if (typeof raw !== 'string') continue;
    const v = raw.trim().toLowerCase();
    if (!v) continue;
    if (!out.includes(v)) out.push(v);
    if (out.length >= cap) break;
  }
  return out;
}

export interface PublicAuthor {
  username: string;
  avatarUrl: string | null;
  sellerTier: string;
  isVerifiedExpert: boolean;
  phoneVerified: boolean;
  emailVerifiedAt: Date | null;
  kycStatus: string;
  /** Member preference: when false the avatar is withheld from the API. */
  feedShowAvatar: boolean;
}

/** Never expose first/last name or any PII on a feed surface. */
export const PUBLIC_AUTHOR_SELECT = {
  username: true,
  avatarUrl: true,
  sellerTier: true,
  isVerifiedExpert: true,
  phoneVerified: true,
  emailVerifiedAt: true,
  kycStatus: true,
  feedShowAvatar: true,
} as const;

export function publicVerification(author: {
  phoneVerified?: boolean | null;
  emailVerifiedAt?: Date | null;
  kycStatus?: string | null;
}) {
  return {
    phoneVerified: author.phoneVerified === true,
    emailVerified: author.emailVerifiedAt != null,
    // Public "ID" means the full KYC check passed. kycIdVerifiedAt is an
    // intermediate ID-lookup timestamp and is not a public verification state.
    idVerified: author.kycStatus === 'VERIFIED',
  };
}

export function authorName(author: { username?: string | null } | null | undefined): string {
  return author?.username ?? 'Anonymous';
}
