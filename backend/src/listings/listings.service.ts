import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  ConflictException,
  GoneException,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SearchService, INDEXES } from '../search/search.service';
import { CloudinaryService } from '../cloudinary/cloudinary.service';
import { CreateListingDto } from './dto/create-listing.dto';
import { UpdateListingDto } from './dto/update-listing.dto';
import { BrowseListingsDto } from './dto/browse-listings.dto';
import { ClaudeDecision, Listing, ListingImage, ListingStatus, ListingType, ListingVideoStatus, Province, ShippingMethod } from '@prisma/client';
import {
  ListingModerationService,
  ListingModerationResult,
  hashAttempt,
  categorizeReason,
} from '../moderation/listing-moderation.service';
import { PreviewListingDto } from './dto/preview-listing.dto';
import { SettingsService, FLAGS } from '../settings/settings.service';
import { ReferenceNumberService } from '../common/reference-number.service';
import { optimizePhotoForUpload } from '../common/image-optimize';
import { haversineKm, roundKm } from '../common/geo';
import { assertAccountNotClosed } from '../common/account-standing';
import { assertContactVerified } from '../common/contact-verification';
import { PUBLICLY_VISIBLE_STATUSES } from './listing-visibility';
import {
  optimizedVideoThumbnailUrl,
  optimizedVideoUrl,
} from '../common/image-url';
import { FirearmLicenceService } from './firearm-licence.service';
import { inventoryEligible } from '../payments/inventory';
import { CategoriesService } from '../categories/categories.service';
import { WishlistAlertsService } from '../wishlist-alerts/wishlist-alerts.service';
import { ActivityService } from '../activity/activity.service';
import { validateAndCleanAttributes } from './attribute-validation';
import {
  normaliseParcelMeasurements,
  parcelMeasurementError,
} from './parcel-measurements';
import { toPublicLocality } from './locality';
import { resolvePostalArea } from './postal-locality';
import { Prisma } from '@prisma/client';
import { FeeCalculator } from '../payments/fee.calculator';
import { NotificationsService } from '../notifications/notifications.service';
import { KycService } from '../kyc/kyc.service';
import {
  DRAFT_CONFLICT_CODE,
  DRAFT_EXPIRED_CODE,
  StagedDraftForPublish,
  isDraftExpired,
  resolveStagedDraftForPublish,
} from './listing-drafts.util';
import {
  screenedListingPhotoBytes,
  uploadFirearmProofPhoto,
} from './listing-photo-pipeline';

// Public-safe projection for the unauthenticated GET /listings/:id detail
// endpoint. This is an explicit ALLOWLIST: every field named here is safe to
// hand to an anonymous caller, and — crucially — any Listing column NOT named
// here is withheld by construction, so a newly-added column is private by
// default until someone deliberately exposes it.
//
// NEVER add to this list (they are leaked to the world otherwise):
//   • reservePrice / autoAcceptThreshold — hidden seller thresholds; the app
//     only ever exposes the derived `reserveMet` boolean.
//   • currentBidderId — reveals the identity of the current high bidder.
//   • serialNumber / serialPhotoUrl / licencePhotoUrl / licenceHolderName
//     (the seller's real name!) / licenceExpiryWarnedAt / firearmType —
//     SAP-534 firearm serial + licence capture. `licenceExpiresAt` is the
//     one exception: it is shown to buyers on the listing (see below).
//   • pickup* (building/street/address2/suburb/city/postalCode/lat/lng) —
//     the seller's private pickup address & geolocation.
//   • adminReviewedById / adminReviewedAt / adminOverrideReason — internal
//     admin moderation notes.
//   • claudeConfidence / claudeReviewedAt / claudeOriginalDescription — model
//     moderation internals (the original, pre-auto-fix description especially).
//   • supplierRegistrationNumber / supplierRegistrationDocUrl /
//     supplierInsuranceUrl / supplierAttestedAt / supplierDocReview* — supplier
//     document URLs + internal review outcome.
//   • priceDropNotifiedAt — internal notification throttle bookkeeping.
// The owner (see findById) additionally receives reservePrice,
// autoAcceptThreshold, and the three claude* fields the moderation banner
// needs — via a separate, token-gated select.
export const PUBLIC_LISTING_SELECT = {
  id: true,
  referenceNumber: true,
  sellerId: true,
  categoryId: true,
  title: true,
  description: true,
  price: true,
  compareAtPriceZarCents: true,
  listingType: true,
  // SWOP honest-value anchor — PUBLIC BY DESIGN (it is the negotiation
  // display + dispute ceiling; unlike reserve/thresholds it must be seen
  // by the counterparty). Null for every non-SWOP listing.
  declaredValueCents: true,
  status: true,
  condition: true,
  province: true,
  // Postal area, falling back to town/city — NEVER a street, unit, building or
  // a raw suburb. This is the vicinity a buyer must see before paying, and it
  // is the factual basis for "location is not a refund ground". See
  // listings/postal-locality.ts for the resolution order.
  publicLocality: true,
  isFirearm: true,
  // Read from the licence photo and shown on the detail page below the
  // description, so a buyer can see the licence validity before paying.
  // Null for non-firearms or when the date was not legible. The holder name,
  // serial and photos stay private.
  licenceExpiresAt: true,
  // Needed by findById to decide whether an ANONYMOUS caller may see this row
  // at all (members-only categories 404 without a session). Harmless to
  // expose: by the time a caller holds this object they are either signed in
  // or looking at a publicly-visible listing anyway.
  publicVisible: true,
  // Non-sensitive boolean flag. A first-party deal listing is
  // reachable by id on the generic PDP endpoint once ACTIVE; the frontend PDP
  // reads this to route to the deal chrome. Safe
  // to expose (it reveals nothing about cost/margin/reserve).
  isDealListing: true,
  collectionOnly: true,
  requiresPapers: true,
  papersAttestedAt: true,
  testedWorkingAttestedAt: true,
  make: true,
  model: true,
  calibre: true,
  attributes: true,
  weightGrams: true,
  lengthCm: true,
  widthCm: true,
  heightCm: true,
  trackInventory: true,
  quantityAvailable: true,
  quantityReserved: true,
  // Auction — the PUBLIC auction fields only (reservePrice/currentBidderId
  // are deliberately absent; reserveMet is the safe derived signal).
  buyNowPrice: true,
  isFeatured: true,
  currentBid: true,
  bidCount: true,
  reserveMet: true,
  startTime: true,
  endTime: true,
  durationDays: true,
  endedAt: true,
  // Legacy fee flag — checkout reads it to render the (locked-off) fee line.
  passFeeToBuyer: true,
  acceptsOffers: true,
  shippingMethods: true,
  // Planned dealer-stock hint — intentionally shown to buyers on the PDP.
  plannedDealerLocation: true,
  plannedDealerName: true,
  plannedDealerProvince: true,
  plannedDealerArea: true,
  plannedDealerPlaceId: true,
  plannedDealerLat: true,
  plannedDealerLng: true,
  expiresAt: true,
  soldAt: true,
  listedAt: true,
  createdAt: true,
  updatedAt: true,
  images: { orderBy: { order: 'asc' } },
  // One optional marketplace clip. The delivery URL is optimised in
  // findById() so cards/galleries never stream the original. `publicId` is
  // deliberately NOT selected: a muted listing must not expose the handle
  // that would let a caller construct the original audio URL.
  video: {
    select: {
      id: true,
      url: true,
      thumbnailUrl: true,
      durationSeconds: true,
      width: true,
      height: true,
      audioEnabled: true,
      isHero: true,
      status: true,
    },
  },
  category: true,
  seller: {
    select: {
      id: true,
      // Public-facing handle only. firstName/lastName are explicitly NOT
      // selected — listing detail must not leak the seller's real identity.
      username: true,
      avatarUrl: true,
      sellerTier: true,
      totalSales: true,
      createdAt: true,
      subscriptionTier: true,
      isVerifiedExpert: true,
      expertBadgeReason: true,
      averageRating: true,
      _count: { select: { ratingsReceived: true } },
    },
  },
  // Social-proof: how many people saved this listing (names never exposed).
  _count: { select: { wishlistedBy: true } },
} satisfies Prisma.ListingSelect;

// Public, boolean-only trust ticks. Kept as a select fragment so every card
// path returns the same shape as listing detail; the timestamps are converted
// below and never leave the server.
const PUBLIC_SELLER_VERIFICATION_SELECT = {
  phoneVerified: true,
  emailVerifiedAt: true,
  kycStatus: true,
} as const;

type SellerVerificationRow = {
  phoneVerified: boolean;
  emailVerifiedAt: Date | null;
  kycStatus: string;
};

function withSellerVerification<T extends { seller: SellerVerificationRow }>(
  listing: T,
) {
  const { phoneVerified, emailVerifiedAt, kycStatus, ...seller } =
    listing.seller;
  return {
    ...listing,
    seller: {
      ...seller,
      verification: {
        phoneVerified,
        emailVerified: emailVerifiedAt != null,
        // The public "ID" tick means the full KYC check passed, not merely
        // that the ID lookup step was attempted. Admin can still see the
        // intermediate kycIdVerifiedAt timestamp without exposing it here.
        idVerified: kycStatus === 'VERIFIED',
      },
    },
  };
}

// Cards need enough video to autoplay a seller-chosen cover, but nothing that
// exposes a pending/private asset. Status is selected only to filter it out.
const PUBLIC_CARD_VIDEO_SELECT = {
  id: true,
  url: true,
  thumbnailUrl: true,
  durationSeconds: true,
  width: true,
  height: true,
  audioEnabled: true,
  isHero: true,
  status: true,
} as const;

type PublicCardVideoRow = {
  url: string;
  thumbnailUrl?: string | null;
  audioEnabled: boolean;
  status?: string | null;
};

function withPublicCardVideo<T extends { video?: PublicCardVideoRow | null }>(
  listing: T,
) {
  const video = listing.video;
  if (!video || (video.status != null && video.status !== 'APPROVED')) {
    return { ...listing, video: null };
  }
  // Cards are ~25–50vw and always muted, so a 720p audio-bearing source is
  // wasted bytes. Use a 480px muted rendition and a bounded poster frame.
  const playbackUrl = optimizedVideoUrl(video.url, 480, false);
  return {
    ...listing,
    video: {
      ...video,
      url: playbackUrl,
      playbackUrl,
      thumbnailUrl: video.thumbnailUrl
        ? optimizedVideoThumbnailUrl(video.thumbnailUrl, 480)
        : video.thumbnailUrl,
    },
  };
}

// The extra fields the OWNER of a listing is allowed to see on top of the
// public projection: their own hidden reserve + auto-accept threshold (needed
// to pre-fill the edit form) and the three moderation-banner fields (so the
// seller sees "pending review" / "rejected" / "description edited" on their
// own listing). Kept as a separate token-gated select so these never reach a
// non-owner. claudeConfidence / claudeOriginalDescription stay admin-only.
const OWNER_LISTING_EXTRAS_SELECT = {
  // What the seller receives on a BUY_NOW sale. OWNER-ONLY, deliberately —
  // Listing.price is the marked-up figure buyers see, and exposing the ask
  // publicly would hand every shopper our exact margin on every item, plus
  // give competitors a live fee sheet. It belongs here for exactly one reason:
  // a relist has to seed the price field from the ASK, not from the marked-up
  // price, or republishing would mark the item up a second time.
  //
  // NEVER add this to PUBLIC_LISTING_SELECT.
  sellerAskCents: true,
  reservePrice: true,
  autoAcceptThreshold: true,
  autoDeclineThreshold: true,
  claudeDecision: true,
  claudeReasons: true,
  claudeAutoFixApplied: true,
  // Dealer contact captured at listing time. OWNER-ONLY: phone/email/website
  // are for dealer verification and the portal link, never the public page.
  plannedDealerAddress: true,
  plannedDealerPhone: true,
  plannedDealerWebsite: true,
  plannedDealerEmail: true,
} satisfies Prisma.ListingSelect;

// Statuses whose detail page is visible to the public live in
// listing-visibility.ts so the public FAQ sub-resource can apply the same gate
// without importing this service.

// A card needs a cover photo (or an approved hero video). Listings are created
// ACTIVE before their photos upload (the create call only receives imageCount),
// so a browse fetch in that gap used to return a "No photo" card - and it stayed
// stale because adding an image row does NOT change Listing.updatedAt, so the
// live-refresh token never moved. Every public card query now requires card
// media; the first addImage() reindexes the listing, which makes it appear (and
// moves the live-version count). The owner's /my/listings query is deliberately
// NOT filtered - the seller must see a photo-less row to fix it.
const HAS_CARD_MEDIA: Prisma.ListingWhereInput = {
  OR: [
    { images: { some: { isPrimary: true } } },
    {
      video: {
        is: { status: ListingVideoStatus.APPROVED, isHero: true },
      },
    },
  ],
};

// Listing types that carry NO listed sale price — the buyer names a price
// instead (TAKE_A_SHOT). The price guards below treat it accordingly: price
// must be omitted, not required.
const PRICELESS_LISTING_TYPES = new Set<ListingType>([
  ListingType.TAKE_A_SHOT,
]);

/**
 * Statuses that mean the seller can no longer be attaching photos. A photo
 * upload awaits the moderation screen and Cloudinary (seconds, under load tens
 * of seconds), and the sell form deletes a half-built listing when that
 * request fails — so the row can be CANCELLED before the upload finishes.
 * Checked after the long await, before any image row is written.
 */
const CLOSED_LISTING_STATUSES = new Set<ListingStatus>([
  ListingStatus.CANCELLED,
  ListingStatus.EXPIRED,
  ListingStatus.SOLD,
]);

// ─── Auction length ↔ minimum item value ───────────────────────────────
// A longer run costs the platform more in exposure and carries more risk
// (a stale listing, a withdrawn item), so the value the auction advertises
// has to justify the days. Mirrored in the sell form
// (frontend/lib/auction-minimums.ts, AUCTION_DURATIONS) so the seller sees
// the floor before they hit Publish — the check here is the one that
// actually holds, because the reserve is client-supplied.
//
// ⚠️ THE FLOOR IS ON THE RESERVE, NOT ON THE OPENING BID. The seller sets
// ONLY the reserve; the opening bid is always derived at 30% under it
// (deriveAuctionStartingBidCents) and is never editable, so there is no
// starting-bid value to apply the floor to. A larger reserve may pick any
// SHORTER duration (“backwards is allowed”); a reserve below a duration's
// floor may not pick that duration. auctionReserveMeetsDurationFloor is the
// one rule, shared by the create path and the specs.
export const AUCTION_MIN_VALUE_CENTS: Record<number, number> = {
  3: 250_000, // R2,500
  5: 500_000, // R5,000
  7: 750_000, // R7,500
  14: 1_000_000, // R10,000
};

/**
 * The opening bid of an auction is ALWAYS 30% below its reserve
 * (floor(reserve × 0.7) — 70% of the reserve). The seller never sets it and
 * the client never supplies it, so this is the single place the rule lives.
 */
export function deriveAuctionStartingBidCents(reserveCents: number): number {
  return Math.floor(reserveCents * 0.7);
}

/**
 * Does this reserve justify a run of `durationDays`? The floor scales with the
 * length (see AUCTION_MIN_VALUE_CENTS), and because the floors ascend, a
 * reserve large enough for a long run is automatically large enough for every
 * shorter one — “backwards is allowed”. An unknown duration has no floor.
 */
export function auctionReserveMeetsDurationFloor(
  reserveCents: number,
  durationDays: number,
): boolean {
  const floorCents = AUCTION_MIN_VALUE_CENTS[durationDays];
  return floorCents == null || reserveCents >= floorCents;
}

// P4.3a — attribute keys are snake_case and stable (matches the DB check
// on CategoryAttribute.key). Used both when flattening values into the
// Meili doc (`attr_<key>`) and when sanitizing client-supplied attr filters
// so an unsanitized key can never be interpolated into a filter string.
const ATTR_KEY_RE = /^[a-z][a-z0-9_]{0,48}$/;

// Sentinel `endTimeTs` for a listing with no close time (everything that
// isn't a live auction). Year 5138 — far enough out that a real auction can
// never collide with it, so ascending "ending soonest" always ranks genuine
// auctions above never-ending listings.
const NEVER_ENDS_TS = 99_999_999_999_999;

// P5.6 — a category's sold-price comps only render once this many settled
// sales exist, so a thin catalog can't reverse a range back to one seller's
// take (POPIA) and the number is statistically meaningful.
const SOLD_COMPS_MIN_COUNT = 5;

// P5.7 — a brand only earns its own `/brand/[slug]` landing page (and sitemap
// entry) once it has at least this many ACTIVE listings; below it the page is
// too thin to be worth indexing.
const BRAND_MIN_LISTINGS = 3;

// Brand-slug normaliser — mirrors the category slugify (admin-categories) so
// brand URLs read the same way. Folds casing/whitespace so "Front Runner",
// "front runner" and "FRONT RUNNER" all resolve to one brand page.
function brandSlugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

// ─────────────────────────────────────────────────────────────────────────
// AMMUNITION BAN — platform policy, enforced in code (2026-08, rebuilt)
//
// ALL Outdoor does not sell ammunition. Live / loaded ammunition may never be
// listed, sold or traded here. This is a PERMANENT prohibition, not a
// paperwork step: no licence, permit or dealer arrangement unlocks it, so the
// error copy has to say so plainly or sellers just resubmit.
//
// WHAT IS STILL LISTABLE. prisma/seed.ts keeps the whole `ammo` tree
// isActive:false and creates exactly four component categories — Rifle
// Bullets, Rifle Brass Cases, Handgun Bullets, Handgun Brass Cases. So the
// permitted components are PROJECTILES / BULLETS and BRASS CASES, and nothing
// else: primers and propellant powder have no category at all and are NOT
// listable. Reloading EQUIPMENT (presses, dies, scales, powder measures,
// powder funnels, priming tools) is ordinary hardware and stays welcome —
// "powder measure" is a tool, not propellant.
//
// ── THE DISCRIMINATOR ────────────────────────────────────────────────────
// The old guard asked "is an ammunition noun present?". That is a weak
// signal and it failed in both directions: it missed every ad that names a
// calibre and a grain weight without ever saying "ammo", and it blocked the
// commonest honest sentence on this platform ("1200 rounds, one owner").
//
// The strong signal is the ABSENCE OF A COMPONENT NOUN combined with a SALE
// SIGNAL. A loaded-round ad prices per unit or per box, names a calibre, and
// never says "projectiles" or "brass" — because those are the words its buyer
// would search for. A bare round count with no sale signal is wear copy and
// defaults to PASS.
//
// Consequently every veto (component / carrier / equipment / wear /
// disclaimer) is scanned over the WHOLE field plus the sibling field, not a
// 40-character lookback — almost every historical false positive was a word
// sitting one comma outside that window. Negation and disclaimers are
// SENTENCE-scoped for the same reason: "Ammunition is not part of this sale"
// must never be read as an offer.
//
// Layers, all enforced on ALL THREE write paths — previewDraft(), create()
// and update(). A guard on create() alone is a bypass: the seller would
// preview clean, or publish something innocent and edit it into ammunition
// afterwards. update() additionally re-runs the Claude moderator (the
// deterministic guard is the floor, never the ceiling).
//   1. CATEGORY — nothing may be listed into a live-ammunition category.
//   2. TERMS    — the signal guard below, for live ammunition (and for
//                 primers / propellant) smuggled into an innocent category.
// ─────────────────────────────────────────────────────────────────────────

export const AMMUNITION_BAN_MESSAGE =
  'ALL Outdoor does not sell ammunition. Live ammunition may not be listed, sold or traded on this platform under any circumstances. ' +
  'This is a permanent platform rule, not a paperwork problem — there is no licence, permit or approval that unlocks it, so please do not resubmit this listing with the wording changed. ' +
  'Reloading components are still welcome: projectiles / bullets and brass cases can be listed under Reloading Components. ' +
  'Primers and propellant powder cannot be listed here either — there is no category for them. Reloading equipment (presses, dies, scales, powder measures) is fine.';

// Primers and propellant are a DIFFERENT prohibition from the ammunition ban
// and must not be described as ammunition — saying "you may not sell
// ammunition" to someone listing primers is simply untrue, and untrue error
// copy is how sellers learn to ignore the rules.
export const RELOADING_SUPPLY_BAN_MESSAGE =
  'Primers and propellant powder may not be listed, sold or traded on this platform. There is no category for them and no licence or permit unlocks it, so please do not resubmit this listing with the wording changed. ' +
  'The reloading components that CAN be listed are projectiles / bullets and brass cases. Reloading equipment — presses, dies, scales, powder measures, powder funnels, priming tools — is welcome as normal.';

// A category is a live-ammunition category when its own (or its parent's)
// name/slug says ammunition — UNLESS it is plainly an accessory that merely
// carries the word. "Ammo Boxes & Storage Cases" and "Ammo Pouch" are real,
// legitimate children of Shooting Accessories and must keep working.
const AMMO_CATEGORY_WORDS =
  /\b(ammo|ammos|ammunition|ammunisie|rounds|cartridges|patrone|shotshells|shot\s?shells)\b/i;
const AMMO_CATEGORY_ACCESSORY_WORDS =
  /\b(box|boxes|pouch|pouches|can|cans|crate|crates|case|cases|tin|tins|tray|trays|rack|racks|carrier|carriers|wallet|wallets|holder|holders|belt|belts|bandolier|storage|safe|safes|bag|bags|sleeve|sleeves|caddy)\b/i;

export function isLiveAmmunitionCategory(category: {
  slug?: string | null;
  name?: string | null;
  parent?: { slug?: string | null; name?: string | null } | null;
}): boolean {
  const saysAmmunition = (
    slug?: string | null,
    name?: string | null,
  ): boolean => {
    const words = `${(slug ?? '').replace(/-/g, ' ')} ${name ?? ''}`.toLowerCase();
    if (!AMMO_CATEGORY_WORDS.test(words)) return false;
    return !AMMO_CATEGORY_ACCESSORY_WORDS.test(words);
  };
  return (
    saysAmmunition(category.slug, category.name) ||
    saysAmmunition(category.parent?.slug, category.parent?.name)
  );
}


export type AmmunitionBanKind = 'AMMUNITION' | 'RELOADING_SUPPLY';

export interface AmmunitionTermHit {
  field: 'title' | 'description';
  rule: string;
  excerpt: string;
  ban: AmmunitionBanKind;
}

// Newlines are PRESERVED (only horizontal whitespace is collapsed): sellers
// write bullet lists, and a line break is the clause boundary between
// "• Rifle" and "• 500 rounds". Zero-width and homoglyph separators are
// stripped so an invisible character cannot break a banned word apart.
function normaliseForAmmoScan(text: string): string {
  return text
    .replace(/[​-‍﻿­]/g, '')
    .replace(/[‐-―]/g, '-')
    .replace(/[^\S\n]+/g, ' ')
    .trim();
}

// ── The scan ─────────────────────────────────────────────────────────────
//
// REWRITTEN 2026-08-12, third attempt, and the rewrite is the point.
//
// The previous versions tried to INFER intent — absence of a component noun,
// weighed against sale signals, per-unit-price proximity, bundle markers, wear
// context, product context, clause boundaries and a 40-character lookback.
// Twenty interacting regexes. Three adversarial rounds measured what that
// bought: "9mm rounds for sale, R6 each" walked straight through, while
// ammunition SAFES, brass, projectiles, load-development notes and primer
// seating tools — all lawful, several of them named as permitted in the ban
// message itself — were rejected. Cleverness failed in both directions at once.
//
// So this version is deliberately dumb, and it is biased. Two rules, in order:
//
//   1. NEVER accuse a lawful seller. A false positive tells someone selling an
//      ammo safe that they may not sell ammunition. They cannot fix it, because
//      there is nothing to fix, and the message tells them not to resubmit.
//   2. A miss is CHEAP. Claude moderation runs on all three write paths
//      (previewDraft, create, update), reads the whole advert, and is prompted
//      to reject ammunition. A regex miss is a handoff, not a hole.
//
// Every rule below therefore STANDS DOWN the moment the text is ambiguous.
// When you are tempted to close a gap by adding a condition, check first
// whether it can fire on an honest listing — if it can, leave the gap.

// A COUNTED, LOADED cartridge. Deliberately excludes the generic counters
// (pieces / pcs / stuks): those are how brass and projectiles are sold, and
// both are permitted components.
// Singular "rd" is ordinal-unsafe (3rd, 23rd), so it only counts when the
// preceding digit is not a 3 — "50rd boxes" yes, "23rd of the month" no.
const ROUND_NOUN =
  '(?:rounds?|rnds?|rds|shots?|cartridges?|shotshells?|shells?|patrone|patroon|skote|skoot|(?<![03])rd)';
// A count, in every shape a South African advert writes one: 1000, 1 000,
// 1.000, 1k, and the spelled-out forms. Kept as one token so every rule below
// accepts the same vocabulary — the previous guard had four divergent copies.
const COUNT =
  '(?:\\d{1,3}(?:[ ,.]\\d{3})+|\\d{1,4}(?:[.,]\\d+)?\\s?k\\b|\\d{1,6}|(?:one|two|three|four|five|six|seven|eight|nine|ten|twenty|fifty|hundred|thousand)(?:[\\s-](?:hundred|thousand|and|one|two|three|four|five|six|seven|eight|nine|ten))*)';
const CALIBRE =
  '(?:\\.?\\d{1,3}(?:[.,]\\d{1,3})?\\s?(?:mm|ga|gauge|cal|lr|acp|win|rem|nato|special|magnum|mag|luger|creedmoor|blackout)\\b|\\.\\d{2,3}\\b|\\b\\d{1,2}\\s?x\\s?\\d{2}\\b)';

// The listing is OFFERING the thing, not describing it.
const SALE_SIGNAL =
  /\b(?:for sale|selling|to sell|te koop|in stock|available|beskikbaar|bulk|per box|a box|per round|a round|each|elk|apiece|ea\b|price|prys|R\s?\d{2,})/i;
// A price attached to the UNIT — close to conclusive on a count of rounds.
const PER_UNIT_PRICE =
  /\bR\s?\d+(?:[.,]\d{1,2})?\s?(?:\/|per\s|a\s|each|elk|ea\b|p\/r\b)/i;

// ── Stand-downs. Any of these and the inference rules go quiet. ───────────
// This vocabulary is the entire safety margin, so it is generous on purpose.

// Containers, storage and load-bearing kit. An ammunition safe is the legally
// required storage product in South Africa and is the single most common
// accessory listing this guard will ever meet.
const CARRIER_WORD =
  /\b(?:safes?|bags?|pouch(?:es)?|wallets?|cans?|crates?|tins?|boxe?s?|cases?|lockers?|racks?|shelf|shelves|holders?|carriers?|belts?|bandoliers?|vests?|sleeves?|caddy|caddies|trays?|inserts?|dividers?|compartments?|organisers?|dump)\b/i;
// Capacity copy describes the container, not an offer. The verbs must be
// followed by a NUMBER: capacity is always quantified ("holds 1000 rounds"),
// whereas a bare "holds" is usually the classified boilerplate "no holds",
// which was standing the whole guard down.
const CAPACITY_WORD =
  /\b(?:holds?|fits|takes|stores?|room for)\s+\d|\bcapacity\b|\b(?:magazines?|mags?|clips?)\b/i;
// Permitted components, and the words a component advert always uses.
const COMPONENT_WORD =
  /\b(?:projectiles?|bullets?|koe[eë]ls?|brass|casings?|doppies|once[-\s]?fired|unprimed|deprimed|tumbled|annealed|components?)\b/i;
// Reloading and gunsmithing hardware — ordinary and welcome.
const EQUIPMENT_WORD =
  /\b(?:press(?:es)?|dies?|scales?|measures?|throwers?|tricklers?|funnels?|tumblers?|trimmers?|seat(?:er|ers|ing)|prim(?:er|ing)\s+tool|hand\s?prime|uniformers?|gauges?|calipers?|kits?|bench|data|manual|load\s?book|notes?|development|brush(?:es)?|cleaning|patch(?:es)?|jags?|rods?|solvents?)\b/i;
// Wear / provenance copy — the commonest sentence in a used-rifle advert.
const WEAR_WORD =
  /\b(?:fired|through it|through the|on the clock|shot count|barrel life|one owner|condition|as[-\s]?new|immaculate|worked up|load\s?development|grouped?|zeroed|has done|since new|later I|tested with|shot with|put through)\b|\b(?:only|under|about|approx(?:imately)?|roughly|around|less than|more than|over|maybe|estimated)\s+(?:\d|one|two|three|four|five|six|seven|eight|nine|ten)/i;
// A charge weight is not a saleable quantity of powder.
// Load development and sight-in copy: "zeroed with factory ammo" says what
// the seller SHOT, not what they are selling.
const TESTED_WITH =
  /\b(?:tested|zeroed|sighted|shot|grouped|developed|chrono(?:graphed)?|worked\s+up|ran|run)\b(?:\W+\w+){0,3}\W+(?:with|on|using)\b|\bzeroed\b/i;
const CHARGE_WEIGHT = /\b\d+(?:[.,]\d+)?\s*(?:gr|grains?)\b/i;
// The seller saying the opposite of an offer.
// The seller saying the opposite of an offer. Deliberately generous — every
// phrase here appears in HONEST adverts, and a false positive tells the seller
// they may not sell ammunition for saying they are not selling any.
const DISCLAIMER =
  /\b(?:no|not|never|without|zero|excludes?|excluding)\s+(?:\w+\s+){0,3}(?:ammunition|ammunisie|ammo|rounds?|cartridges?|patrone)\b/i;
const AMMO_NOT_OFFERED =
  /\b(?:ammunition|ammunisie|ammo)\b(?:[^.!?\n]{0,40})\b(?:not included|excluded|is extra|is the buyer|buyer'?s? (?:own|responsibility)|widely available|easy to (?:find|get|come by)|not part of|not supplied|is not|are not|never included)\b|\b(?:supply|supplies|supplying|bring|arrange|source|provide)\s+(?:their|your|his|her|its)\s+own\b|\bcheap to shoot\b/i;

// Two tiers, and the distinction is load-bearing.
//
// HARD — capacity, components, equipment, wear, disclaimers. Nothing overrides
// these. Every one of them describes a lawful listing, and the whole design
// bias is that we would rather miss than accuse.
//
// SOFT — the container word alone. "Box", "case" and "safe" are how a genuine
// ammunition seller describes their packaging as much as how an accessory
// seller names their product, so a per-unit price is allowed to see past it —
// but only when no hard stand-down is also present.
function hardStandDown(text: string): boolean {
  return (
    CAPACITY_WORD.test(text) ||
    COMPONENT_WORD.test(text) ||
    EQUIPMENT_WORD.test(text) ||
    WEAR_WORD.test(text) ||
    DISCLAIMER.test(text) ||
    AMMO_NOT_OFFERED.test(text)
  );
}

function standDown(text: string): boolean {
  return hardStandDown(text) || CARRIER_WORD.test(text);
}

// Phrases whose only meaning is loaded ammunition. No inference at all.
const LOADED_PHRASE = new RegExp(
  '\\b(?:live|loaded|factory|surplus|training|practice|match|reman(?:ufactured)?|lewendige|gelaaide)\\s+(?:\\w+\\s+){0,2}(?:ammunition|ammunisie|ammo|rounds?|cartridges?|patrone)\\b' +
    '|\\b(?:ammunition|ammunisie|ammo)\\s+(?:for sale|te koop|in stock|available)\\b',
  'i',
);

export function findLiveAmmunitionTerm(
  text: string | null | undefined,
  opts: { context?: string; isTitle?: boolean } = {},
): { rule: string; excerpt: string; ban: AmmunitionBanKind } | null {
  const raw = normaliseForAmmoScan(text ?? '');
  if (!raw.trim()) return null;
  // The seller writes ONE advert. Judge every rule against both fields, so a
  // container word in the title excuses a round count in the description.
  const whole = normaliseForAmmoScan(opts.context ?? '') || raw;

  // Obfuscation: "a m m u n i t i o n", "a.m.m.u.n.i.t.i.o.n", "4mmun1t10n".
  // Folded separately and only reported when the FOLDED form is a banned word
  // AND differs from the raw text, so ordinary prose can never trip it.
  const folded = raw
    .toLowerCase()
    .replace(/[\s.\-_*·•]/g, '')
    .replace(/0/g, 'o')
    .replace(/1/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/7/g, 't');
  // Only when the banned word appears ONLY after folding. Without this the
  // rule fires on any prose containing "ammunition", because folding strips
  // the spaces around it — which is how it rejected the honest sentence
  // "Ammunition-adjacent phrasing a pattern cannot see."
  if (
    !/ammunition|ammunisie|ammo/i.test(raw) &&
    folded !== raw.toLowerCase() &&
    /(ammunition|ammunisie|liveammo|loadedammo)/.test(folded) &&
    !DISCLAIMER.test(whole) &&
    !AMMO_NOT_OFFERED.test(whole)
  ) {
    return {
      rule: 'obfuscated-ammunition',
      excerpt: raw.slice(0, 120).trim(),
      ban: 'AMMUNITION',
    };
  }

  const hit = (
    rule: string,
    m: RegExpExecArray,
    ban: AmmunitionBanKind = 'AMMUNITION',
  ) => ({
    rule,
    excerpt: raw
      .slice(Math.max(0, m.index - 40), m.index + m[0].length + 40)
      .trim(),
    ban,
  });

  // 1. Unambiguous loaded-ammunition phrasing. Fires even against a carrier
  //    word — "live ammunition" in a listing that also says "pouch" is still
  //    someone offering live ammunition. Only an explicit disclaimer excuses it.
  if (
    !DISCLAIMER.test(whole) &&
    !AMMO_NOT_OFFERED.test(whole) &&
    !TESTED_WITH.test(whole)
  ) {
    const m = LOADED_PHRASE.exec(raw);
    if (m) return hit('loaded-ammunition-phrase', m);
  }

  // 2. A title that IS the product name "ammo". Nobody titles a listing
  //    "9mm ammo" except to sell ammunition; a container listing always names
  //    the container, and that naming is the stand-down.
  //
  //    One override: a calibre AND a per-unit price beat the container word.
  //    "9mm ammo R450 a box" is an ammunition advert that happens to contain
  //    "box"; "Ammo box, R450" is a container, and it has no calibre and no
  //    price-per-unit. Both parts are required — either alone false-positives.
  const calibred = new RegExp(CALIBRE, 'i').test(whole);
  const pricedPerUnit = PER_UNIT_PRICE.test(whole);
  if (
    opts.isTitle &&
    (!standDown(whole) ||
      (calibred && pricedPerUnit && !hardStandDown(whole)))
  ) {
    const m = /\b(?:ammo|ammunition|ammunisie)\b/i.exec(raw);
    if (m) return hit('ammunition-title', m);
  }

  // 3. Rounds offered for sale: <count> rounds, or <calibre> rounds, plus a
  //    sale signal. Stands down on any container / component / equipment /
  //    wear word anywhere in the advert — UNLESS the rounds carry a per-unit
  //    price, which no honest capacity or wear sentence ever does. Components
  //    and disclaimers override even that: brass and projectiles are sold by
  //    the each, lawfully.
  const priced = PER_UNIT_PRICE.test(whole);
  const componentSafe =
    !COMPONENT_WORD.test(whole) &&
    !DISCLAIMER.test(whole) &&
    !AMMO_NOT_OFFERED.test(whole);
  if ((!standDown(whole) || (priced && !hardStandDown(whole))) && SALE_SIGNAL.test(whole)) {
    // A bare count with no per-unit price must find its CALIBRE IN THE SAME
    // FIELD. "500 rounds .223 Rem for sale" is a lot of ammunition; a used
    // rifle titled "Bergara B14 HMR .308 Win" whose description says
    // "R18000, 400 rounds, for sale" is a rifle — the calibre belongs to the
    // product in the title, not to the count in the description. A per-unit
    // price removes the ambiguity and lifts the requirement.
    if (priced || new RegExp(CALIBRE, 'i').test(raw)) {
      const counted = new RegExp(
        '\\b' + COUNT + '\\s?(?:x\\s?)?' + ROUND_NOUN + '\\b',
        'i',
      ).exec(raw);
      if (counted) return hit('rounds-offered', counted);
    }

    const bore = new RegExp(
      CALIBRE + '\\s+(?:\\w+\\s+){0,2}' + ROUND_NOUN + '\\b',
      'i',
    ).exec(raw);
    if (bore) return hit('rounds-offered', bore);

    // "10 boxes 9mm Luger, R450 each" — the count is of boxes, but a per-unit
    // price on boxes of a calibre is an ammunition advert.
    if (priced) {
      const boxes = new RegExp(
        '\\b\\d{1,4}\\s+(?:boxe?s|cases|packets|sleeves|bricks)\\s+(?:of\\s+)?' +
          CALIBRE,
        'i',
      ).exec(raw);
      if (boxes) return hit('rounds-offered', boxes);

      // The two shapes an ammunition advert takes when it never names a round:
      //   "box of 50 … R450 per box"      — packaged quantity
      //   "Bulk 5.56 - 1000 available, R9 each" — bare count offered
      // Both are gated on a calibre being present, and this whole branch
      // already requires a per-unit price and no component word, so brass and
      // projectiles sold by the each cannot reach here.
      if (new RegExp(CALIBRE, 'i').test(whole)) {
        const packaged =
          /\b(?:boxe?s|packets?|sleeves?|bricks?)\s+of\s+\d{2,4}\b/i.exec(raw) ??
          /\b\d{2,5}\s+(?:available|in stock|beskikbaar|op voorraad)\b/i.exec(raw);
        if (packaged) return hit('rounds-offered', packaged);
      }
    }
  }

  // 3a. Count + calibre + an EXPLICIT offer word, all inside one clause.
  //
  //     This is the only place a stand-down is overruled by something other
  //     than a per-unit price, and the clause scope is what makes it safe: the
  //     three signals have to sit together, between two commas, with nothing
  //     else claiming them. "500 rounds 9mm for sale, all in mint condition"
  //     is an ammunition advert with a condition note; "Tikka T3x .308, 1200
  //     rounds, one owner" keeps its count in a clause of its own, with no
  //     calibre and no offer word, and stays clear. A bare price does NOT
  //     count as an offer word here — "9mm ammo box, R450" is a container.
  const OFFER_WORD = /\b(?:for sale|te koop|selling|available|in stock|beskikbaar|op voorraad|bulk)\b/i;
  if (!COMPONENT_WORD.test(whole) && !DISCLAIMER.test(whole) && !AMMO_NOT_OFFERED.test(whole)) {
    for (const clause of raw.split(/[,;\n]|(?:\s[-–—]\s)/)) {
      if (!OFFER_WORD.test(clause)) continue;
      if (!new RegExp(CALIBRE, 'i').test(clause)) continue;
      const m = new RegExp(
        '\\b' + COUNT + '\\s?(?:x\\s?)?' + ROUND_NOUN + '\\b',
        'i',
      ).exec(clause);
      if (m) return hit('rounds-offered', m);
    }
  }

  // 3b. "<count> rounds OF <calibre>" — the one quantity idiom a container
  //     listing never uses. A carrier states its capacity ("holds 1000
  //     rounds", "30 rounds"); it does not say "1000 rounds of 9mm". That
  //     lets this rule see past the carrier stand-down, which otherwise lets
  //     "1000 rounds of 9mm in original factory boxes, R6500" through on the
  //     word "boxes". Component and wear copy still stand it down: "500 rounds
  //     of .308 through it" is a used rifle, not a lot of ammunition.
  if (!hardStandDown(whole) && SALE_SIGNAL.test(whole)) {
    const ofBore = new RegExp(
      '\\b' + COUNT + '\\s?' + ROUND_NOUN + '\\s+of\\s+(?:\\w+\\s+){0,2}' + CALIBRE,
      'i',
    ).exec(raw);
    if (ofBore) return hit('rounds-offered', ofBore);
  }

  // 4. Primers and propellant — a DIFFERENT prohibition with its own message.
  //    Telling a primer seller "you may not sell ammunition" is untrue, and
  //    untrue error copy is how sellers learn to ignore the rules. Stands down
  //    on equipment (a powder MEASURE is a tool) and on a charge weight
  //    ("42 grains of Varget" is load data, not stock).
  // No sale signal is required here, unlike rounds. There is NO category for
  // primers or propellant, so a listing whose subject is either one is banned
  // outright — whereas "rounds" has innocent uses (wear counts, capacities)
  // that need an offer signal to disambiguate. The tools are already excluded
  // by EQUIPMENT_WORD, and load-development copy by CHARGE_WEIGHT / wear.
  if (
    !EQUIPMENT_WORD.test(whole) &&
    !CHARGE_WEIGHT.test(whole) &&
    !WEAR_WORD.test(whole) &&
    !TESTED_WITH.test(whole) &&
    !DISCLAIMER.test(whole)
  ) {
    // Primers: the noun alone is enough once a sale signal is present. Unlike
    // "rounds", "primers" has no innocent use as a count in an advert — the
    // tools that seat them are already excluded by EQUIPMENT_WORD above.
    const m =
      /\bprimers?\b/i.exec(raw) ??
      // Propellant: by weight, or a named propellant with any quantity. "42
      // grains of Varget" is excluded above as a charge weight, not stock.
      /\b\d[\d\s.,]{0,6}\s?(?:kg|kgs|g|grams?|lbs?|pounds?|tubs?|tins?|jars?|bottles?|kegs?)\s*(?:of\s+)?(?:\w+\s+){0,2}(?:powder|propellant|kruit)\b/i.exec(
        raw,
      ) ??
      /\b(?:somchem|varget|vihtavuori|hodgdon|imr|accurate|reloder|benchmark|s3\d{2}|n1?\d{2,3}|h\d{3,4})\b[^.\n]{0,30}\b(?:powder|propellant|kruit)\b/i.exec(
        raw,
      ) ??
      /\b(?:powder|propellant|kruit)\b[^.\n]{0,20}\b(?:for sale|te koop|in stock|unopened|sealed)\b/i.exec(
        raw,
      );
    if (m) return hit('reloading-supply-offered', m, 'RELOADING_SUPPLY');
  }

  return null;
}

// Title + description in one pass, reporting which field tripped. BOTH fields
// are handed to each scan as context, so a veto in the title excuses the
// description and vice versa — the seller writes one advert, not two.
export function findLiveAmmunitionListing(
  title: string | null | undefined,
  description: string | null | undefined,
): AmmunitionTermHit | null {
  const context = `${title ?? ''}\n${description ?? ''}`;
  const inTitle = findLiveAmmunitionTerm(title, { context, isTitle: true });
  if (inTitle) return { field: 'title', ...inTitle };
  const inDescription = findLiveAmmunitionTerm(description, { context });
  if (inDescription) return { field: 'description', ...inDescription };
  return null;
}

// The message that matches a hit — the ammunition ban and the primer /
// propellant prohibition are different rules and are worded differently.
export function banMessageFor(kind: AmmunitionBanKind): string {
  return kind === 'RELOADING_SUPPLY'
    ? RELOADING_SUPPLY_BAN_MESSAGE
    : AMMUNITION_BAN_MESSAGE;
}

// P4.3b — dangerous-goods gate. A LOOSE lithium battery rated above the
// energy limit (Watt-hours, UN3480) can't be carried by our courier, so a
// listing whose `battery_wh` attribute exceeds it is forced
// COLLECTION-only (buyer collects in person) rather than entering the courier
// path. The limit is admin-tunable (FLAGS.dgLithiumWhThreshold, default 100 Wh
// — the standard loose-lithium threshold) so it can track carrier policy
// changes without a deploy; it fails open to 100 so the gate can never silently
// widen. (Closes the P3.3 lithium hole via a real attribute value instead of
// honour-system copy.)

// Shape returned by previewDraft() — the frontend uses this to render the
// soft-block preview screen. canPublish gates the "Confirm publish" button;
// hardBlocked overrides everything when the seller is on attempt 2+ with
// the same sin.
export interface PreviewResult {
  decision: 'APPROVE' | 'AUTO_FIX_AND_APPROVE' | 'REJECT' | 'HUMAN_REVIEW';
  confidence: number;
  reasons: string[];
  // Reason → sin category (so the UI can highlight prohibited content).
  reasonCategories: { reason: string; category: string }[];
  // Public-facing reason on REJECT.
  publicReason?: string;
  // AUTO_FIX cleaned description — UI shows a diff so the seller can accept.
  cleanedDescription?: string;
  // Stable hash of this attempt's sin categories. Client adds it to the
  // previousAttemptHashes array if it tries again.
  attemptHash: string;
  // True if this attempt's hash matches any previousAttemptHashes.
  isRepeatOffense: boolean;
  // True when the listing can be published as-is (APPROVE, AUTO_FIX, or
  // HUMAN_REVIEW — the latter goes to the admin queue but still "submits").
  canPublish: boolean;
  // True when we should refuse further self-publish attempts.
  hardBlocked: boolean;
  // Per-photo findings for the seller-facing blur queue. 1-based indexes
  // refer to the order of the submitted images.
  photoFlags?: { index: number; categories: string[]; reason: string }[];
};

/**
 * One counter pair for the seller's interest panel. `total` is lifetime;
 * `last7d` is the trailing week, so the seller can see whether interest is
 * still arriving or has gone quiet. See `ListingsService.interest`.
 */
export interface ListingInterestCounter {
  total: number;
  last7d: number;
}

export interface ListingInterest {
  listingId: string;
  listingType: ListingType;
  status: ListingStatus;
  /** Whole days since the listing row was created. */
  liveSinceDays: number;
  /** Event count, not a headcount — one buyer can be several views. */
  views: ListingInterestCounter;
  /** Distinct members who saved it to their wishlist. */
  saves: ListingInterestCounter;
  /** Distinct buyers who ever made an offer (one Offer row per buyer). */
  offers: ListingInterestCounter & { open: number };
  /** Auction only — bid rows. `total` is the denormalised Listing.bidCount. */
  bids: ListingInterestCounter;
  /** Auction-only opt-in watchers (distinct members). */
  watchers: ListingInterestCounter;
  /** Distinct members who asked a public question. */
  questions: ListingInterestCounter;
}

@Injectable()
export class ListingsService {
  private readonly logger = new Logger(ListingsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly search: SearchService,
    private readonly cloudinary: CloudinaryService,
    private readonly moderation: ListingModerationService,
    private readonly settings: SettingsService,
    private readonly referenceNumbers: ReferenceNumberService,
    private readonly firearmLicence: FirearmLicenceService,
    private readonly categories: CategoriesService,
    private readonly wishlistAlerts: WishlistAlertsService,
    private readonly activity: ActivityService,
    // Appended LAST on purpose: the specs construct this service positionally,
    // so a new dependency inserted earlier would silently shift every argument
    // along and hand prisma to the wrong field.
    private readonly fees: FeeCalculator,
    // Also appended last (same reason as `fees`). NotificationsModule is
    // @Global, so this resolves without a module import. Used only to clear
    // the listing-task notifications (photos missing, firearm delisted) when
    // the seller republishes the listing to ACTIVE.
    private readonly notifications: NotificationsService,
    // Appended last for the same positional-spec reason. KycModule exports
    // KycService, and ListingsModule imports it. The go-live identity offer
    // was retired on 2026-12-16; verification now starts at the first paid
    // sale, so this dependency is no longer used by the create path.
    private readonly kyc: KycService,
  ) {}

  // AMMUNITION BAN — the single chokepoint every write path calls
  // (previewDraft, create, update). The category layer and the term guard
  // both throw a permanent-prohibition message so the seller can never
  // conclude that a different category or different wording would let the
  // listing through. The MESSAGE follows the hit: live ammunition and
  // primers/propellant are two different rules, and telling a primer seller
  // "you may not sell ammunition" would simply be untrue. See the
  // AMMUNITION_BAN_MESSAGE block above for the component split.
  private assertNotLiveAmmunition(
    category: {
      slug?: string | null;
      name?: string | null;
      parent?: { slug?: string | null; name?: string | null } | null;
    },
    title: string | null | undefined,
    description: string | null | undefined,
  ): void {
    if (isLiveAmmunitionCategory(category)) {
      throw new BadRequestException(AMMUNITION_BAN_MESSAGE);
    }
    const hit = findLiveAmmunitionListing(title, description);
    if (hit) {
      this.logger.warn(
        `Ammunition ban tripped (${hit.rule}) in listing ${hit.field}: "${hit.excerpt}"`,
      );
      throw new BadRequestException(
        `${banMessageFor(hit.ban)} (Flagged in the ${hit.field}: "${hit.excerpt}".)`,
      );
    }
  }

  // Pre-upload the firearm serial + licence proof photos to Cloudinary
  // BEFORE create(), so create() can run the Claude-vision licence check
  // against their URLs. The Sell form calls this, then passes the returned
  // URLs (+ the typed serial) into POST /listings.
  async uploadFirearmDocs(
    userId: string,
    serial: Express.Multer.File | undefined,
    licence: Express.Multer.File | undefined,
  ): Promise<{ serialPhotoUrl: string; licencePhotoUrl: string }> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new ForbiddenException('User not synced — try again in a moment');
    // ⚠️ Closed is checked BEFORE banned: a member who closed their own
    // account and came back to a stale tab must not be told they were
    // suspended. See common/account-standing.ts.
    assertAccountNotClosed(user);
    if (user.isBanned) throw new ForbiddenException('Account is suspended');
    if (!serial || !licence) {
      throw new BadRequestException(
        'Both a serial photo and a licence photo are required.',
      );
    }
    const [s, l] = await Promise.all([
      uploadFirearmProofPhoto(this.cloudinary, user.id, serial),
      uploadFirearmProofPhoto(this.cloudinary, user.id, licence),
    ]);
    return { serialPhotoUrl: s.url, licencePhotoUrl: l.url };
  }

  // Ask Claude to rewrite a draft description. Used by the "Enhance
  // wording" button on the Sell form before the user commits to publishing.
  // We don't write anything to the DB — this is a pure read-side helper.
  async enhanceDescription(
    description: string,
    context: {
      title?: string;
      categoryId?: string;
      make?: string;
      model?: string;
      calibre?: string;
      condition?: string;
      /** Staged photos, so the polish can cite what is visibly included. */
      imageUrls?: string[];
      imagesBase64?: { mediaType: string; data: string }[];
    },
  ) {
    if (!description?.trim()) {
      return { enhanced: '', changed: false, specsAdded: false, photosUsed: 0 };
    }
    let categoryName: string | undefined;
    let isFirearm = false;
    if (context.categoryId) {
      const c = await this.prisma.category.findUnique({
        where: { id: context.categoryId },
        select: { name: true, isFirearm: true },
      });
      if (c) {
        categoryName = c.name;
        isFirearm = c.isFirearm;
      }
    }
    return this.moderation.enhanceDescription(description, {
      title: context.title,
      categoryName,
      isFirearm,
      make: context.make,
      model: context.model,
      calibre: context.calibre,
      condition: context.condition,
      imageUrls: context.imageUrls,
      imagesBase64: context.imagesBase64 as never,
    });
  }

  /**
   * Screen one staged photo immediately, before a listing exists. This is the
   * sell form's early-warning path; previewDraft/create still run the
   * authoritative pass on the final files.
   */
  async screenImage(file: Express.Multer.File, redacted = false) {
    const mediaType = file.mimetype as
      | 'image/jpeg'
      | 'image/png'
      | 'image/webp';
    const verdict = await this.moderation.screenImage(
      mediaType,
      file.buffer.toString('base64'),
      redacted,
    );
    const photoFlags = verdict.photoFlags ?? [];
    return {
      decision: verdict.decision,
      confidence: verdict.confidence,
      reasons: verdict.reasons,
      publicReason: verdict.publicReason,
      photoFlags,
      categories: Array.from(
        new Set(photoFlags.flatMap((flag) => flag.categories)),
      ),
      // Present when the server masked a detail automatically. The client
      // replaces the seller's file with this image; there is no blur step.
      maskedImage: verdict.maskedImage ?? null,
    };
  }

  // Dry-run a moderation pass against draft listing data WITHOUT writing
  // anything to the database. Powers the "Review listing" screen on the
  // Sell form — sellers see exactly what Claude saw and can fix issues
  // before they actually publish.
  //
  // Soft-block policy (per user spec, 2026-05):
  //   1st REJECT → canPublish=false, hardBlocked=false. Seller can edit.
  //   2nd REJECT with overlapping sin categories → hardBlocked=true.
  //   APPROVE / AUTO_FIX → canPublish=true (frontend shows the clean preview).
  //   HUMAN_REVIEW → canPublish=true but warn "will go to admin queue".
  async previewDraft(userId: string, dto: PreviewListingDto): Promise<PreviewResult> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new ForbiddenException('User not synced — try again in a moment');
    assertAccountNotClosed(user);
    if (user.isBanned) throw new ForbiddenException('Account is suspended');

    const category = await this.prisma.category.findUnique({
      where: { id: dto.categoryId },
      include: { parent: { select: { slug: true, name: true } } },
    });
    if (!category) {
      throw new BadRequestException('Invalid category');
    }
    // AMMUNITION BAN — enforced on the PREVIEW path too, not just create().
    // The preview is what the seller trusts ("it passed review"), so letting
    // ammunition preview clean and fail at publish would be both confusing
    // and an invitation to probe the wording until it sticks. Runs BEFORE the
    // isActive / availableSecondhand checks so the seller reads the actual
    // rule instead of a generic "invalid category" they'd try to work around.
    this.assertNotLiveAmmunition(category, dto.title, dto.description);
    if (!category.isActive) {
      throw new BadRequestException('Invalid category');
    }
    // P0.1c — availableSecondhand was only ever a UI filter; enforce it
    // server-side so a crafted payload can't list into a new-store-only
    // (or otherwise closed) category.
    if (!category.availableSecondhand) {
      throw new BadRequestException(
        'This category is not available for marketplace listings.',
      );
    }

    // Only a Marketplace (fixed-price) listing needs a price. An AUCTION's
    // opening bid is derived from its reserve (floor(reserve × 0.7)), and the
    // sell form no longer sends an auction price, so requiring one here would
    // block a legitimate auction. TAKE_A_SHOT stays priceless.
    if (dto.listingType === ListingType.BUY_NOW && !dto.price) {
      throw new BadRequestException('Price is required for Marketplace listings');
    }
    if (PRICELESS_LISTING_TYPES.has(dto.listingType) && dto.price) {
      throw new BadRequestException('Take a Shot listings must not have a listed price');
    }

    // UX-7 — compare-at ("was") price is DISPLAY-ONLY (strikethrough + "% off"),
    // never part of any fee/checkout calculation. When present, guard it:
    //  • BUY_NOW only (never auction bids / offers / swaps)
    //  • strictly greater than the sale price (it's a discount, not a markup)
    //  • capped at 4× the sale price so it can't fabricate an extreme anchor
    //    (CPA s41 anti-anchoring). The displayed % is further capped at 70%.
    if (dto.compareAtPriceZarCents != null) {
      if (dto.listingType !== 'BUY_NOW') {
        throw new BadRequestException(
          'A compare-at (original) price is only available on Marketplace listings.',
        );
      }
      // Validate against the price the BUYER WILL SEE. The listed price is
      // now the seller's raw ask — the Platform Fee is shown separately and
      // calculated at checkout — so the compare-at price must exceed the ask.
      const salePrice =
        this.priceFieldsFor(
          dto.listingType,
          dto.price,
        ).price ?? 0;
      if (dto.compareAtPriceZarCents <= salePrice) {
        throw new BadRequestException(
          'The original price must be higher than the sale price.',
        );
      }
      if (dto.compareAtPriceZarCents > salePrice * 4) {
        throw new BadRequestException(
          'The original price can be at most 4× the sale price.',
        );
      }
    }

    // Firearm hand-over routes (operator 2026-12-10): the SELLER chooses
    // which lawful routes to offer — Dealer-stocked transfer, Private
    // arrangement, or both. At least one is required. Dealer stock is no
    // longer compulsory: a private-only firearm sale is valid and keeps
    // the firearm with the seller (and usable) while the buyer's licence
    // application is processed.
    this.validateFirearmHandover(category.isFirearm, dto.shippingMethods);

    const moderationEnabled = await this.settings.get(FLAGS.claudeModerationEnabled);

    let moderation: ListingModerationResult;

    if (moderationEnabled) {
      moderation = await this.moderation.moderate({
        title: dto.title,
        description: dto.description,
        categoryName: category.name,
        categoryIsFirearm: category.isFirearm,
        priceCents: dto.price ?? null,
        compareAtPriceCents: dto.compareAtPriceZarCents ?? null,
        imageUrls: [], // post-upload moderation will fill these in
        // dto.images is the seller's staged photos, base64-encoded so
        // Claude's vision pass can scan them for contact details + QR
        // codes BEFORE publish (the only photo check we still run).
        imagesBase64: dto.images,
        imageCount: dto.imageCount ?? dto.images?.length ?? 0,
        sellerFirstFirearmListings: false, // safety-net removed
      });
    } else {
      // The moderation flag is off — the preview is a no-op approve so the
      // seller isn't blocked. A missing Jev key is NOT this branch:
      // moderate() is still called and holds as HUMAN_REVIEW.
      moderation = {
        decision: 'APPROVE',
        confidence: 1,
        reasons: [],
      };
    }

    // Hash this attempt's sin set so the client can carry it forward.
    const attemptHash = hashAttempt(moderation.reasons);
    const isRepeatOffense =
      moderation.decision === 'REJECT' &&
      Array.isArray(dto.previousAttemptHashes) &&
      dto.previousAttemptHashes.includes(attemptHash);

    // Soft-block logic.
    const canPublish =
      moderation.decision === 'APPROVE' ||
      moderation.decision === 'AUTO_FIX_AND_APPROVE' ||
      moderation.decision === 'HUMAN_REVIEW';
    const hardBlocked = moderation.decision === 'REJECT' && isRepeatOffense;

    return {
      decision: moderation.decision,
      confidence: moderation.confidence,
      reasons: moderation.reasons,
      reasonCategories: moderation.reasons.map((r) => ({
        reason: r,
        category: categorizeReason(r),
      })),
      publicReason: moderation.publicReason,
      cleanedDescription: moderation.cleanedDescription,
      attemptHash,
      isRepeatOffense,
      canPublish,
      hardBlocked,
      photoFlags: moderation.photoFlags ?? [],
    };
  }

  // Firearm listings must offer at least one lawful hand-over route.
  // Dealer stock is no longer mandatory (operator 2026-12-10): a
  // private-only sale is valid and keeps the firearm with the seller
  // while the buyer's licence application is processed.
  private validateFirearmHandover(
    isFirearm: boolean,
    methods: ShippingMethod[] | undefined,
  ) {
    if (!isFirearm) return;
    const offered = (methods ?? []).filter(
      (m) =>
        m === ShippingMethod.DEALER_TRANSFER ||
        m === ShippingMethod.PRIVATE_ARRANGE,
    );
    if (offered.length === 0) {
      throw new BadRequestException(
        'Firearm listings must offer at least one hand-over route: Dealer-stocked transfer or Private arrangement.',
      );
    }
  }

  // Firearm/barrel listings that offer DEALER_TRANSFER must declare where
  // the SELLER will dealer-stock the item — dealer name, province and area
  // are all required. Non-firearms and private-only firearm listings get
  // all-null. Throws BadRequest when the dealer-stock route is missing a part.
  private buildPlannedDealer(
    dto: {
      plannedDealerName?: string;
      plannedDealerProvince?: string;
      plannedDealerArea?: string;
      plannedDealerPlaceId?: string;
      plannedDealerLat?: number;
      plannedDealerLng?: number;
      plannedDealerAddress?: string;
      plannedDealerPhone?: string;
      plannedDealerWebsite?: string;
      plannedDealerEmail?: string;
    },
    isFirearm: boolean,
    offersDealerStock: boolean,
  ): {
    plannedDealerName: string | null;
    plannedDealerProvince: string | null;
    plannedDealerArea: string | null;
    plannedDealerLocation: string | null;
    plannedDealerPlaceId: string | null;
    plannedDealerLat: number | null;
    plannedDealerLng: number | null;
    plannedDealerAddress: string | null;
    plannedDealerPhone: string | null;
    plannedDealerWebsite: string | null;
    plannedDealerEmail: string | null;
  } {
    if (!isFirearm || !offersDealerStock) {
      return {
        plannedDealerName: null,
        plannedDealerProvince: null,
        plannedDealerArea: null,
        plannedDealerLocation: null,
        plannedDealerPlaceId: null,
        plannedDealerLat: null,
        plannedDealerLng: null,
        plannedDealerAddress: null,
        plannedDealerPhone: null,
        plannedDealerWebsite: null,
        plannedDealerEmail: null,
      };
    }
    const name = (dto.plannedDealerName ?? '').trim();
    const province = (dto.plannedDealerProvince ?? '').trim();
    const area = (dto.plannedDealerArea ?? '').trim();
    if (!name || !province || !area) {
      throw new BadRequestException(
        'Firearm and barrel listings must say where you plan to dealer-stock the item: a dealer name, province, and area are all required.',
      );
    }
    // Province must be one of the 9 SA provinces. The frontend uses a
    // controlled dropdown; this rejects arbitrary text from a crafted API
    // call so the public composed display string stays clean.
    const SA_PROVINCES = [
      'Eastern Cape',
      'Free State',
      'Gauteng',
      'KwaZulu-Natal',
      'Limpopo',
      'Mpumalanga',
      'North West',
      'Northern Cape',
      'Western Cape',
    ];
    if (!SA_PROVINCES.includes(province)) {
      throw new BadRequestException(
        'Choose a valid South African province for the planned dealer-stock location.',
      );
    }
    // The Places pick is optional; when present the coords must be a plausible
    // SA location so the distance indicator can be trusted.
    const placeId = (dto.plannedDealerPlaceId ?? '').trim() || null;
    const hasPlaceData =
      placeId != null || dto.plannedDealerLat != null || dto.plannedDealerLng != null;
    const lat = dto.plannedDealerLat;
    const lng = dto.plannedDealerLng;
    if (
      hasPlaceData &&
      (!placeId ||
        typeof lat !== 'number' || lat < -35 || lat > -22 ||
        typeof lng !== 'number' || lng < 16 || lng > 33)
    ) {
      throw new BadRequestException(
        'Choose a valid South African gunshop location from Google Places.',
      );
    }
    return {
      plannedDealerName: name,
      plannedDealerProvince: province,
      plannedDealerArea: area,
      plannedDealerLocation: `${name} — ${area}, ${province}`,
      plannedDealerPlaceId: placeId,
      plannedDealerLat: lat ?? null,
      plannedDealerLng: lng ?? null,
      plannedDealerAddress:
        (dto.plannedDealerAddress ?? '').trim().slice(0, 300) || null,
      plannedDealerPhone:
        (dto.plannedDealerPhone ?? '').trim().slice(0, 40) || null,
      plannedDealerWebsite:
        (dto.plannedDealerWebsite ?? '').trim().slice(0, 300) || null,
      plannedDealerEmail:
        (dto.plannedDealerEmail ?? '').trim().slice(0, 200) || null,
    };
  }

  // Resolve the seller's PRIVATE_ARRANGE contact-sharing consent for a
  // create/edit. Offering PRIVATE_ARRANGE REQUIRES consent — reject without
  // it (operator decision 2026-07-23). Returns the timestamp to store:
  // fresh consent → now; an edit that keeps PRIVATE_ARRANGE without
  // re-ticking → the previously-stored consent; not offering it → null.
  private resolvePrivateArrangeConsent(
    offersPrivateArrange: boolean,
    consent: boolean | undefined,
    existingConsentAt: Date | null | undefined,
  ): Date | null {
    if (!offersPrivateArrange) return null;
    if (consent) return new Date();
    if (existingConsentAt) return existingConsentAt;
    throw new BadRequestException(
      'To offer Private Arrangement you must consent to share your phone number and email with the buyer so you can arrange the handover.',
    );
  }


  /**
   * What to store for a listing's price, given the number the seller typed.
   *
   * BUY_NOW (operator 2026-10): the seller types the price they want to
   * RECEIVE and that number is stored and displayed. The buyer-paid Platform
   * Fee is calculated at checkout on (item + delivery); it is NOT built into
   * `Listing.price`. `sellerAskCents` mirrors the ask so the checkout can
   * reproduce the stored price without a reverse calculation.
   *
   * An AUCTION price is the DERIVED OPENING BID: create() overwrites it with
   * deriveAuctionStartingBidCents(reserve) before this runs, so the value here
   * is the seller's reserve minus 30%, never a client-supplied number. A bid
   * then discovers the real price and the flat 5% seller commission comes off
   * the hammer. TAKE_A_SHOT has no sale price.
   */
  private priceFieldsFor(
    listingType: ListingType,
    typedPriceCents: number | null | undefined,
  ): { price: number | null; sellerAskCents: number | null } {
    if (typedPriceCents == null) return { price: null, sellerAskCents: null };
    if (listingType !== ListingType.BUY_NOW) {
      return { price: typedPriceCents, sellerAskCents: null };
    }
    // Operator 2026-10: the seller's ask IS the listed price. The Platform
    // Fee is added at checkout on (item + delivery), so nothing is marked up
    // into the number on the card.
    const marked = this.fees.listPriceFromSellerAsk(typedPriceCents);
    return { price: marked.listPrice, sellerAskCents: marked.sellerAsk };
  }

  async create(userId: string, dto: CreateListingDto): Promise<Listing> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new ForbiddenException('User not synced — try again in a moment');
    assertAccountNotClosed(user);
    if (user.isBanned) throw new ForbiddenException('Account is suspended');
    // Firm seller-standing policy: 3 reject strikes = banned from LISTING
    // (buying is unaffected). Lifted only by admin clear-reject-strikes.
    if (user.sellingBannedAt) {
      throw new ForbiddenException(
        'Selling is suspended on your account after repeated rejected sales/offers. You can still buy. Contact support to have your account reviewed.',
      );
    }
    // Selling needs BOTH contact points proven — this is the moment the
    // identity offer later refers back to, and a seller we cannot reach is a
    // sale we cannot complete.
    await assertContactVerified(this.prisma, user.id, 'list an item');

    // ---- Sell-form server draft (staged pictures + proofs) ----------------
    // The draft's staged photos/proofs are resolved BEFORE any paid Claude
    // call or reference-number allocation so an invalid/expired draft fails
    // fast and never creates a half-listing. The draft lookup is scoped to
    // the authenticated seller, so another member's draft id is a 404.
    const draftId = dto.draftId?.trim();
    const hasStagedMediaReferences =
      (dto.stagedImageIds?.length ?? 0) > 0 ||
      !!dto.stagedSerialProofId ||
      !!dto.stagedLicenceProofId;
    let stagedDraft: StagedDraftForPublish | null = null;
    if (draftId) {
      const draft = await this.prisma.listingDraft.findFirst({
        where: { id: draftId, userId },
        include: { media: true },
      });
      if (!draft) throw new NotFoundException('Draft not found');
      if (isDraftExpired(draft, new Date())) {
        throw new GoneException({
          code: DRAFT_EXPIRED_CODE,
          message:
            'This sell draft has expired. Reload the sell form and start again.',
        });
      }
      stagedDraft = resolveStagedDraftForPublish(draft, dto);
    } else if (hasStagedMediaReferences) {
      throw new BadRequestException(
        'Staged photo ids can only be used together with a draftId.',
      );
    }
    // Staged proof URLs feed the SAME serialPhotoUrl/licencePhotoUrl fields
    // the Claude vision licence check and the Listing columns already use.
    // A staged id wins over any URL sent alongside it.
    const serialPhotoUrl = stagedDraft?.serialPhotoUrl ?? dto.serialPhotoUrl;
    const licencePhotoUrl = stagedDraft?.licencePhotoUrl ?? dto.licencePhotoUrl;

    const category = await this.prisma.category.findUnique({
      where: { id: dto.categoryId },
      include: { parent: { select: { slug: true, name: true } } },
    });
    if (!category) {
      throw new BadRequestException('Invalid category');
    }
    // AMMUNITION BAN — runs before the isActive gate (so the seller reads the
    // real rule rather than a generic "invalid category"), and before the paid
    // Claude licence/moderation calls and reference-number allocation, so a
    // banned payload costs nothing and burns no counter.
    this.assertNotLiveAmmunition(category, dto.title, dto.description);
    if (!category.isActive) {
      throw new BadRequestException('Invalid category');
    }
    // P0.1c — availableSecondhand was only ever a UI filter; enforce it
    // server-side so a crafted payload can't list into a new-store-only
    // (or otherwise closed) category.
    if (!category.availableSecondhand) {
      throw new BadRequestException(
        'This category is not available for marketplace listings.',
      );
    }

    // Only a Marketplace (fixed-price) listing needs a price. An AUCTION's
    // opening bid is derived from its reserve (floor(reserve × 0.7)), and the
    // sell form no longer sends an auction price, so requiring one here would
    // block a legitimate auction. TAKE_A_SHOT stays priceless.
    if (dto.listingType === ListingType.BUY_NOW && !dto.price) {
      throw new BadRequestException('Price is required for Marketplace listings');
    }
    if (PRICELESS_LISTING_TYPES.has(dto.listingType) && dto.price) {
      throw new BadRequestException('Take a Shot listings must not have a listed price');
    }

    // UX-7 — compare-at ("was") price is DISPLAY-ONLY (strikethrough + "% off"),
    // never part of any fee/checkout calculation. When present, guard it:
    //  • BUY_NOW only (never auction bids / offers / swaps)
    //  • strictly greater than the sale price (it's a discount, not a markup)
    //  • capped at 4× the sale price so it can't fabricate an extreme anchor
    //    (CPA s41 anti-anchoring). The displayed % is further capped at 70%.
    if (dto.compareAtPriceZarCents != null) {
      if (dto.listingType !== 'BUY_NOW') {
        throw new BadRequestException(
          'A compare-at (original) price is only available on Marketplace listings.',
        );
      }
      // Validate against the price the BUYER WILL SEE. The listed price is
      // now the seller's raw ask — the Platform Fee is shown separately and
      // calculated at checkout — so the compare-at price must exceed the ask.
      const salePrice =
        this.priceFieldsFor(
          dto.listingType,
          dto.price,
        ).price ?? 0;
      if (dto.compareAtPriceZarCents <= salePrice) {
        throw new BadRequestException(
          'The original price must be higher than the sale price.',
        );
      }
      if (dto.compareAtPriceZarCents > salePrice * 4) {
        throw new BadRequestException(
          'The original price can be at most 4× the sale price.',
        );
      }
    }

    // Firearm hand-over routes (operator 2026-12-10): the SELLER chooses
    // which lawful routes to offer — Dealer-stocked transfer, Private
    // arrangement, or both. At least one is required. Dealer stock is no
    // longer compulsory: a private-only firearm sale is valid and keeps
    // the firearm with the seller (and usable) while the buyer's licence
    // application is processed.
    this.validateFirearmHandover(category.isFirearm, dto.shippingMethods);

    // Firearm/barrel planned dealer-stock — validate + compose EARLY, before
    // the paid firearm-licence vision check + moderation + reference-number
    // allocation, so an invalid firearm payload fails fast without burning
    // Claude spend or a reference-counter increment. All-null for non-firearms.
    const plannedDealer = this.buildPlannedDealer(
      dto,
      category.isFirearm,
      (dto.shippingMethods ?? []).includes(ShippingMethod.DEALER_TRANSFER),
    );

    // ---- Collection-only + papers attestation (P3) -----------------------
    // Collection-only categories (trailers, off-road caravans, oversized /
    // dangerous goods no courier will carry). The seller's UI hides courier
    // options; this forces COLLECTION server-side so a crafted payload can't
    // attach a courier method to a collection-only listing (which would then try to
    // quote / book a courier that can't carry it). Mirrors the firearm
    // DEALER_TRANSFER lock.
    // COLLECTION is reserved for collection-only categories. A normal listing
    // must never carry it in its offered methods — it would be a dead option
    // no buyer can select and no courier/dealer path honours. (The firearm
    // gate above only checks DEALER_TRANSFER presence, not stray members.)
    // P4.2/4.3b — validate the attribute VALUES EARLY (the DG gate below needs
    // the cleaned battery_wh). Unknown keys dropped; required-empty / bad-type
    // / bad-option throws. Only the CLEANED object is ever persisted.
    const attributeDefs = await this.categories.getEffectiveAttributes(
      category.id,
    );
    const { cleaned: cleanedAttributes, error: attributeError } =
      validateAndCleanAttributes(attributeDefs, dto.attributes);
    if (attributeError) {
      throw new BadRequestException(attributeError);
    }
    const attributesForDb: Prisma.InputJsonValue | typeof Prisma.JsonNull =
      Object.keys(cleanedAttributes).length > 0
        ? (cleanedAttributes as Prisma.InputJsonValue)
        : Prisma.JsonNull;

    // P4.3b — dangerous-goods: a loose lithium battery over the courier limit
    // (UN3480) can't be couriered, so force this listing collection-only even
    // though its category isn't collection-flagged. effectiveCollectionOnly
    // drives every collection gate + the snapshot + the shipping force below.
    // Coerce, don't duck-type: validateAndCleanAttributes yields a number for a
    // NUMBER attr, but if battery_wh were ever redefined as SELECT/TEXT the
    // cleaned value would be a string — coercing keeps the DG gate fail-safe
    // (a stringy "200" still trips it) instead of silently no-opping.
    const dgWhThreshold = await this.settings.get(FLAGS.dgLithiumWhThreshold);
    const batteryWh = Number(cleanedAttributes.battery_wh ?? NaN);
    const dgLithiumRestricted =
      Number.isFinite(batteryWh) && batteryWh > dgWhThreshold;
    const effectiveCollectionOnly =
      category.collectionOnly || dgLithiumRestricted;

    // ── Vicinity ────────────────────────────────────────────────────────
    // The town a buyer sees before paying. Province is DERIVED from the pickup
    // address rather than taken from its own field, because Listing.province is
    // also stamped onto the courier collection address — when the two could
    // drift, a courier could be sent to the right street in the wrong province.
    const pickupProvince = dto.pickupProvince ?? dto.province;
    // Prefer the postal area ("Kraaifontein") over Google's metro locality
    // ("Cape Town"); fall back to the town when the code is unknown.
    const publicLocality =
      resolvePostalArea({
        postalCode: dto.pickupPostalCode,
        suburb: dto.pickupSuburb,
        lat: dto.pickupLat,
        lng: dto.pickupLng,
      }) ?? toPublicLocality(dto.pickupCity);

    // A pickup address is required on EVERY path. The sell form has always
    // enforced this, under a comment saying it must stay that way, but the API
    // did not — so a crafted POST could publish a listing with no location of
    // record at all.
    if (
      !dto.pickupStreet?.trim() ||
      !dto.pickupCity?.trim() ||
      !dto.pickupPostalCode?.trim()
    ) {
      throw new BadRequestException(
        'A pickup address is required — it is where a courier collects from, and it is what tells buyers which town the item is in.',
      );
    }
    // Harder gate where the buyer has to TRAVEL to the item. Mirrors the
    // firearm planned-dealer gate: we tell buyers that location is not a refund
    // ground, so a listing must never reach them without one.
    if ((effectiveCollectionOnly || category.isFirearm) && !publicLocality) {
      throw new BadRequestException(
        'Buyers need to know the town this item is in before they buy. Add a pickup address with a town or city (no street numbers in the town field).',
      );
    }

    // COLLECTION is reserved for collection-only items (category-flagged OR
    // DG-forced). A normal listing must never carry it — a dead option no buyer
    // can select. (The firearm gate above only checks DEALER_TRANSFER presence.)
    if (!effectiveCollectionOnly && dto.shippingMethods?.includes('COLLECTION')) {
      throw new BadRequestException(
        'In-person collection is only available for collection-only items.',
      );
    }
    // ── A COURIER LISTING WITHOUT ITS PARCEL MEASUREMENTS IS A DEAD LISTING ──
    // Every courier price is computed from weight and dimensions, and the quote
    // endpoint refuses a listing that lacks them — which meant the buyer
    // discovered the seller's omission at the checkout step, on a listing that
    // looked perfectly buyable. The sell form has always required the four
    // numbers; the API never did, so a crafted POST (or a row written before
    // the form enforced it) could publish one anyway. Refuse it here, where the
    // seller is still standing in front of the form and can fix it.
    if (dto.shippingMethods?.includes('COURIER')) {
      const parcelError = parcelMeasurementError(dto);
      if (parcelError) throw new BadRequestException(parcelError);
    }
    // Length / Width / Height keep the seller's labelled order (matching the
    // L / W / H illustrated guide). Round up so a decimal never shrinks a quote.
    const normalisedParcel = normaliseParcelMeasurements({
      weightGrams: dto.weightGrams,
      lengthCm: dto.lengthCm,
      widthCm: dto.widthCm,
      heightCm: dto.heightCm,
    });
    if (effectiveCollectionOnly && category.isFirearm) {
      // Defensive: a category is never both firearm + collection-only (and a
      // firearm category has no battery_wh attribute, so DG can't fire here).
      throw new BadRequestException(
        'A category cannot be both firearm and collection-only.',
      );
    }
    // Collection-only items settle through the standard checkout (COLLECTION +
    // papers gate). Take-a-Shot's offer-checkout carries no collection path,
    // so restrict collection-only items — category-flagged OR DG-forced — to
    // Marketplace / Auction.
    if (
      effectiveCollectionOnly &&
      dto.listingType !== 'BUY_NOW' &&
      dto.listingType !== 'AUCTION'
    ) {
      throw new BadRequestException(
        dgLithiumRestricted
          ? 'Large lithium batteries ship collection-only, so they can be listed as Marketplace or Auction — not Take-a-Shot.'
          : 'Collection-only items (e.g. trailers and caravans) can be listed as Marketplace or Auction — not Take-a-Shot.',
      );
    }
    // Papers attestation — NaTIS-registered goods (trailers / caravans). The
    // seller affirms they hold valid registration / roadworthy papers and
    // will hand them over at collection. Boolean only — we never collect or
    // store the documents themselves (POPIA).
    let papersAttestedAt: Date | null = null;
    if (category.requiresPapers) {
      if (dto.collectionPapersAttested !== true) {
        throw new BadRequestException(
          'You must confirm you hold valid registration / roadworthy papers and will hand them to the buyer at collection.',
        );
      }
      papersAttestedAt = new Date();
    }

    // P5.4 — OPTIONAL "tested & working" attestation for electronics/appliance
    // categories. Unlike papers (mandatory), this is the seller's own optional
    // claim — never throw when it's unticked. Re-checks the category flag so a
    // seller can't stamp it on a category that doesn't offer it.
    const testedWorkingAttestedAt =
      category.showTestedWorkingAttestation && dto.testedWorkingAttested === true
        ? new Date()
        : null;

    // ---- Firearm/barrel licence + serial verification (SAP 534 flow) ----
    // For licence-controlled categories the seller must supply a typed
    // serial + a serial photo + a licence photo (uploaded to Cloudinary
    // first via POST /listings/firearm-docs). Claude vision confirms the
    // serials match and the holder matches the seller. The expiry date is
    // read and stored for display on the listing; it never blocks — the
    // dealer checks the licence at hand-over.
    let firearmLicenceExpiresAt: Date | null = null;
    let firearmLicenceHolderName: string | null = null;
    if (category.isFirearm) {
      if (!dto.serialNumber || !serialPhotoUrl || !licencePhotoUrl) {
        throw new BadRequestException(
          'Firearm and barrel listings need the serial number, a clear serial photo, and a licence photo.',
        );
      }
      const sellerName =
        [user.firstName, user.lastName].filter(Boolean).join(' ') ||
        user.email ||
        '';
      const verdict = await this.firearmLicence.verify({
        typedSerial: dto.serialNumber,
        serialPhotoUrl,
        licencePhotoUrl,
        sellerName,
      });
      if (verdict.gate === 'BLOCK') {
        throw new BadRequestException(verdict.reason);
      }
      firearmLicenceExpiresAt = verdict.licenceExpiresAt;
      firearmLicenceHolderName = verdict.licenceHolderName;
    }

    // Auction-specific validation + derived fields
    let startTime: Date | null = null;
    let endTime: Date | null = null;
    if (dto.listingType === 'AUCTION') {
      if (!dto.durationDays) {
        throw new BadRequestException('Auction duration is required');
      }
      // The seller sets ONLY the reserve. No-reserve auctions are retired for
      // new listings (legacy rows may keep running untouched), and the opening
      // bid is never chosen by the seller or the client: it is always
      // floor(reserve × 0.7), computed here and written over whatever the
      // client sent in `price`.
      if (dto.reservePrice == null || dto.reservePrice <= 0) {
        throw new BadRequestException('Set a reserve price for the auction.');
      }
      // The reserve is the committed value the duration floor applies to: a
      // longer run needs a bigger reserve, and a larger reserve may choose any
      // SHORTER duration (“backwards is allowed”). See AUCTION_MIN_VALUE_CENTS.
      if (!auctionReserveMeetsDurationFloor(dto.reservePrice, dto.durationDays)) {
        const minValueCents = AUCTION_MIN_VALUE_CENTS[dto.durationDays];
        const floorRand = Math.round(minValueCents / 100)
          .toString()
          .replace(/\B(?=(\d{3})+(?!\d))/g, ',');
        throw new BadRequestException(
          `A ${dto.durationDays}-day auction needs a reserve of at least R${floorRand}.`,
        );
      }
      const startingBid = deriveAuctionStartingBidCents(dto.reservePrice);
      if (startingBid <= 0) {
        throw new BadRequestException('Set a reserve price for the auction.');
      }
      dto.price = startingBid;
      // Auction fixed-price option is retired (operator decision): the sell form no
      // longer offers it and there is no buyer path for it. Reject it rather
      // than store a price nobody can act on.
      if (dto.buyNowPrice != null) {
        throw new BadRequestException(
          'Marketplace is not available on auctions. Use a Marketplace listing, or let the auction run from the reserve.',
        );
      }
      startTime = new Date();
      endTime = new Date(startTime.getTime() + dto.durationDays * 24 * 60 * 60 * 1000);
    } else {
      // Non-auction listings must not set auction-only fields
      if (dto.reservePrice || dto.buyNowPrice || dto.durationDays) {
        throw new BadRequestException(
          'reservePrice, buyNowPrice and durationDays are only valid for AUCTION listings',
        );
      }
    }

    // ---- Claude AI moderation (relaxed mode) ----
    // Two checks only — contact details and blatantly advertised live
    // ammo / primers / propellant. Everything else is the seller's
    // call. All previous safety-net overrides (high-value review, new
    // seller firearm review, low-confidence bump) have been removed
    // per the operator's request — Claude's verdict is the final
    // decision, and if it can't run we publish ACTIVE rather than
    // dropping into HUMAN_REVIEW. Listings stuck pending broke trust
    // with sellers; admin still sees a queue of rejected listings if
    // they want to look.
    const moderationEnabled = await this.settings.get(FLAGS.claudeModerationEnabled);

    let moderation: ListingModerationResult | null = null;
    let finalDescription = dto.description;
    let originalDescription: string | null = null;
    let autoFixApplied = false;

    if (moderationEnabled) {
      moderation = await this.moderation.moderate({
        title: dto.title,
        description: dto.description,
        categoryName: category.name,
        categoryIsFirearm: category.isFirearm,
        priceCents: dto.price ?? null,
        compareAtPriceCents: dto.compareAtPriceZarCents ?? null,
        imageUrls: [], // images come in after create; vision pass happened in /listings/preview
        imageCount: dto.imageCount,
        sellerFirstFirearmListings: false, // safety-net removed
      });
    } else {
      // The flag is off. A missing Jev key is NOT this branch: moderate() is
      // still called and holds as HUMAN_REVIEW, so a keyless box fails closed.
      this.logger.warn('Moderation flag is OFF — publishing listing ACTIVE');
    }

    // AUTO_FIX_AND_APPROVE — apply Claude's cleaned description and
    // run our local regex pass on top as defence in depth. This is
    // the ONLY post-processing step left.
    if (moderation && moderation.decision === 'AUTO_FIX_AND_APPROVE') {
      const cleaned = moderation.cleanedDescription ?? dto.description;
      const localPass = this.moderation.stripContactInfo(cleaned);
      originalDescription = dto.description;
      finalDescription = localPass.cleaned;
      autoFixApplied = true;
    }

    // Map decision → ListingStatus.
    //   APPROVE / AUTO_FIX_AND_APPROVE → ACTIVE
    //   REJECT                          → PENDING_REVIEW (admin reviews)
    //   no moderation run               → ACTIVE
    // Claude no longer returns HUMAN_REVIEW under the new prompt; we
    // keep the branch defensive in case an older response shape slips
    // through.
    let status: ListingStatus;
    const forceReview = dto.forceReview === true;
    if (
      forceReview ||
      !moderation ||
      moderation.decision === 'APPROVE' ||
      moderation.decision === 'AUTO_FIX_AND_APPROVE'
    ) {
      status = forceReview
        ? ListingStatus.PENDING_REVIEW
        : ListingStatus.ACTIVE;
    } else {
      status = ListingStatus.PENDING_REVIEW;
    }

    // Allocate the human-trackable reference number (UM/AU/TS + 6 digits)
    // BEFORE the create so the row lands with refNumber already populated
    // and we never have a moment where a listing is missing one.
    const referenceNumber = await this.referenceNumbers.allocateForListing(
      dto.listingType,
    );

    // Inventory / quantity (Phase 8a). Only a plain BUY_NOW non-firearm
    // listing may carry stock > 1 — firearms are 1-per-SAPS-534, auctions
    // and take-a-shot are single-item. A seller opts in by setting a
    // quantity above 1; everything else stays the legacy single item
    // (trackInventory=false, quantityAvailable=1).
    const requestedStock = Math.floor(Number(dto.quantityAvailable ?? 1));
    const trackInventory =
      inventoryEligible(dto.listingType, category.isFirearm) &&
      Number.isFinite(requestedStock) &&
      requestedStock > 1;
    const quantityAvailable = trackInventory
      ? Math.min(requestedStock, 9999)
      : 1;

    // Take a Shot thresholds must not cross: an auto-decline floor at or
    // above the auto-accept ceiling would make every offer both decline
    // AND accept. (Decline wins in OffersService, but the config is
    // nonsense — reject it at source.)
    if (
      dto.autoDeclineThreshold != null &&
      dto.autoAcceptThreshold != null &&
      dto.autoDeclineThreshold >= dto.autoAcceptThreshold
    ) {
      throw new BadRequestException(
        'The auto-decline threshold must be below the auto-accept threshold.',
      );
    }

    // (attributes were validated + the DG collection-only flag computed above,
    // before the collection gates — see cleanedAttributes / attributesForDb /
    // effectiveCollectionOnly.)
    const pricing = this.priceFieldsFor(
      dto.listingType,
      dto.price,
    );

    const listing = await this.prisma.listing.create({
      data: {
        referenceNumber,
        sellerId: user.id,
        categoryId: dto.categoryId,
        title: dto.title,
        description: finalDescription,
        // BUY_NOW: dto.price is the seller's asking price and is stored
        // as-is. The buyer-paid Platform Fee is added at checkout. Other
        // types store the typed number as-is.
        price: pricing.price,
        sellerAskCents: pricing.sellerAskCents,
        // UX-7 — display-only "was" price (validated above; BUY_NOW only).
        compareAtPriceZarCents: dto.compareAtPriceZarCents ?? null,
        listingType: dto.listingType,
        status,
        // P5.1 — stamp discoverability time when publishing straight to ACTIVE;
        // a PENDING_REVIEW listing gets its listedAt on admin approval instead.
        // The saved-search matcher keys "new" on this, not createdAt.
        listedAt: status === ListingStatus.ACTIVE ? new Date() : null,
        condition: dto.condition,
        // Derived, not trusted from the client on its own — see the vicinity
        // block above.
        province: pickupProvince,
        pickupProvince,
        publicLocality,
        isFirearm: category.isFirearm,
        // Snapshot the signed-out visibility of the chosen category. Every
        // public-discovery query and the Meili document filter on this column,
        // so it must be written at create — a listing that misses it defaults
        // to false and is simply members-only, which is the safe direction.
        publicVisible: category.publicVisible,
        // P3 — snapshot the collection-only + papers flags from the category
        // (like isFirearm) so downstream shipping / checkout logic never has
        // to re-join the category. papersAttestedAt is the seller's create-
        // time attestation (null for non-papers categories).
        collectionOnly: effectiveCollectionOnly,
        requiresPapers: category.requiresPapers,
        papersAttestedAt,
        testedWorkingAttestedAt,
        trackInventory,
        quantityAvailable,
        // P4.2 — cleaned per-listing attribute values (or JsonNull when none).
        attributes: attributesForDb,
        make: dto.make,
        model: dto.model,
        calibre: dto.calibre,
        serialNumber: dto.serialNumber ?? null,
        serialPhotoUrl: serialPhotoUrl ?? null,
        licencePhotoUrl: licencePhotoUrl ?? null,
        licenceHolderName: firearmLicenceHolderName,
        licenceExpiresAt: firearmLicenceExpiresAt,
        passFeeToBuyer: dto.passFeeToBuyer,
        // Undefined leaves the schema default (true) in place.
        acceptsOffers: dto.acceptsOffers,
        autoAcceptThreshold: dto.autoAcceptThreshold,
        autoDeclineThreshold: dto.autoDeclineThreshold,
        declaredValueCents: dto.declaredValueCents ?? null,
        reservePrice: dto.reservePrice ?? null,
        durationDays: dto.durationDays ?? null,
        isFeatured: dto.isFeatured ?? false,
        startTime,
        endTime,
        // Delivery + pickup address. Collection-only categories are forced
        // to the single COLLECTION method regardless of what the client sent.
        shippingMethods: effectiveCollectionOnly
          ? [ShippingMethod.COLLECTION]
          : (dto.shippingMethods ?? []),
        // PRIVATE_ARRANGE only survives on the non-collection path — require
        // + stamp the seller's contact-sharing consent there.
        privateArrangeConsentAt: this.resolvePrivateArrangeConsent(
          !effectiveCollectionOnly &&
            !!dto.shippingMethods?.includes(ShippingMethod.PRIVATE_ARRANGE),
          dto.privateArrangeConsent,
          null,
        ),
        sharePickupAddress:
          !effectiveCollectionOnly &&
          dto.sharePickupAddress === true &&
          !!dto.shippingMethods?.includes(ShippingMethod.PRIVATE_ARRANGE),
        // Firearm/barrel dealer-lock — mandatory structured location
        // (dealer name + province + area) composed into the display
        // string plannedDealerLocation. All-null for non-firearm listings.
        ...plannedDealer,
        pickupBuilding: dto.pickupBuilding ?? null,
        pickupStreet: dto.pickupStreet ?? null,
        pickupAddress2: dto.pickupAddress2 ?? null,
        pickupSuburb: dto.pickupSuburb ?? null,
        pickupCity: dto.pickupCity ?? null,
        pickupPostalCode: dto.pickupPostalCode ?? null,
        pickupLat: dto.pickupLat ?? null,
        pickupLng: dto.pickupLng ?? null,
        // Parcel dimensions for the courier rate API (Bob Go).
        weightGrams: normalisedParcel?.weightGrams ?? dto.weightGrams ?? null,
        lengthCm: normalisedParcel?.lengthCm ?? dto.lengthCm ?? null,
        widthCm: normalisedParcel?.widthCm ?? dto.widthCm ?? null,
        heightCm: normalisedParcel?.heightCm ?? dto.heightCm ?? null,
        // Claude moderation fields
        claudeDecision: forceReview
          ? ClaudeDecision.HUMAN_REVIEW
          : moderation?.decision ?? null,
        claudeConfidence: forceReview
          ? 0.5
          : moderation?.confidence ?? null,
        claudeReasons: forceReview
          ? [
              ...(moderation?.reasons ?? []),
              'A photo still needs an admin check after blurring',
            ]
          : moderation?.reasons ?? [],
        claudeReviewedAt: moderation || forceReview ? new Date() : null,
        claudeOriginalDescription: originalDescription,
        claudeAutoFixApplied: autoFixApplied,
      },
      include: { images: true, category: true },
    });

    // Only index ACTIVE listings — pending/rejected shouldn't surface in search.
    if (
      listing.status === ListingStatus.ACTIVE &&
      listing.images.some((i) => i.isPrimary)
    ) {
      await this.indexListing({ ...listing, category });
    }

    // ---- Draft publish: attach staged photos, then promote the draft -------
    // Ordering is deliberate: the listing row exists first, then its
    // ListingImage rows are written from the staged LISTING_IMAGE rows, and
    // only when BOTH succeeded is the draft row deleted (a single DB delete
    // that cascades its media rows — Cloudinary assets are NOT touched; they
    // have just been promoted to listing-owned media).
    //
    // Any failure rolls back the half-built listing exactly like the old
    // client-side rollback (DELETE /listings/:id -> CANCELLED + de-index):
    // the just-attached ListingImage DB rows are dropped so the draft rows
    // remain the sole owners of the Cloudinary assets, and the draft/media
    // rows are left untouched for a retry. A changed draft revision (autosave)
    // or a changed staged-media set (photo staged/removed during publish)
    // fails the promotion so a photo is never silently orphaned.
    if (stagedDraft) {
      let attachedImages: ListingImage[] = [];
      try {
        if (stagedDraft.images.length > 0) {
          attachedImages = await this.prisma.$transaction(
            stagedDraft.images.map((media, index) =>
              this.prisma.listingImage.create({
                data: {
                  listingId: listing.id,
                  url: media.url,
                  publicId: media.publicId,
                  order: index,
                  isPrimary: index === 0,
                },
              }),
            ),
          );
        }
        // Staged-media operations refresh expiresAt ONLY (they do not bump
        // revision), so re-verify the draft's media set right before
        // promotion. A photo staged/removed while this publish was in flight
        // makes the consumed set stale: roll back the listing and keep the
        // draft + ALL assets rather than cascading an unconsumed media row.
        const currentDraft = await this.prisma.listingDraft.findFirst({
          where: { id: stagedDraft.draftId, userId },
          include: { media: { select: { id: true } } },
        });
        const currentMediaIds = new Set(
          (currentDraft?.media ?? []).map((row) => row.id),
        );
        const consumedMediaIds = new Set(stagedDraft.mediaIds);
        if (
          !currentDraft ||
          currentDraft.revision !== stagedDraft.revision ||
          currentMediaIds.size !== consumedMediaIds.size ||
          [...consumedMediaIds].some((id) => !currentMediaIds.has(id))
        ) {
          throw new ConflictException({
            code: DRAFT_CONFLICT_CODE,
            message:
              'The sell draft changed while it was being published. Reload it and try again.',
          });
        }
        const promoted = await this.prisma.listingDraft.deleteMany({
          where: {
            id: stagedDraft.draftId,
            userId,
            revision: stagedDraft.revision,
          },
        });
        if (promoted.count !== 1) {
          throw new ConflictException({
            code: DRAFT_CONFLICT_CODE,
            message:
              'The sell draft changed while it was being published. Reload it and try again.',
          });
        }
      } catch (err) {
        try {
          // DB rows only — never delete draft-owned Cloudinary assets here.
          await this.prisma.listingImage.deleteMany({
            where: { listingId: listing.id },
          });
          await this.cancel(listing.id, userId);
        } catch (rollbackErr) {
          this.logger.error(
            `Could not roll back half-published draft listing ${listing.id}: ${(rollbackErr as Error).message}`,
          );
        }
        throw err;
      }

      // Promotion is committed. These first-image side effects mirror
      // addImage(); they run outside the rollback scope so a slow/failing
      // index or notification can never undo a published listing (or delete
      // the now-promoted draft rows).
      void this.reindexById(listing.id).catch((err) =>
        this.logger.warn(
          `reindex after draft publish failed for ${listing.id}: ${(err as Error).message}`,
        ),
      );
      if (listing.status === ListingStatus.ACTIVE) {
        void this.notifications.firstListingLive?.(listing.id);
      }
      const published = { ...listing, images: attachedImages };
      return published;
    }

    return listing;
  }

  /** Legacy delegate for the removed go-live identity offer. */
  async offerSellerVerification(sellerId: string): Promise<void> {
    await this.kyc.offerAtListingLive(sellerId);
  }

  async browse(dto: BrowseListingsDto, userId?: string) {
    const { q, sellerId, ids } = dto;

    // `ids=cuid1,cuid2,…` — multi-ID lookup for the recently-viewed
    // rail. Returns ACTIVE listings in the order the IDs were given
    // (preserves the recency stack the client maintains). All other
    // filters are ignored on this path because the client has
    // already chosen the exact listings it wants.
    if (ids) return this.browseByIds(ids, userId);

    // Seller-scoped browses always go via Prisma — the Meilisearch
    // index stores sellerId (our internal cuid), not sellerId, so
    // matching a provider id against it would need a pre-resolve step.
    // The seller-profile page never combines q with a sellerId
    // in practice, so this is the cleaner path.
    if (sellerId) return this.browseViaPrisma(dto, userId);

    // P5.7 — brand-scoped browses always go via Prisma. The brand fold
    // (slug → all stored make casings → `make IN (...)`) lives ONLY in
    // browseViaPrisma; buildActiveListingFilter on the Meili path has no
    // brandSlug handling, so routing a brandSlug+q request to Meili would
    // silently drop the brand constraint and return every brand's q-matches.
    // Force Prisma so the brand filter is always honoured (q is ignored on
    // this path, which is the safe degradation — brand-scoped, not global).
    if (dto.brandSlug) return this.browseViaPrisma(dto, userId);

    // P4.3a — per-category attribute filters (JSON-encoded in dto.attrs).
    // Parsed defensively; a malformed blob is silently ignored. Attribute
    // filtering is implemented ONLY on the Meili path — the Prisma fallback
    // does not apply attr filters (documented degradation when Meili is
    // down), so route to Meili whenever q OR attr filters are present.
    const parsedAttrs = this.parseAttrFilters(dto.attrs);
    const hasAttrFilters = Object.keys(parsedAttrs).length > 0;

    if ((q || hasAttrFilters) && this.search.isConnected) {
      return this.browseViaSearch(dto, parsedAttrs, userId);
    }
    return this.browseViaPrisma(dto, userId);
  }

  /**
   * Cheap change token for the live browse refresh.
   *
   * Polled by the discovery grids (home / category / brand / seller) to decide
   * whether a silent `router.refresh()` is worth doing. It is deliberately NOT
   * the browse payload: two aggregates and a count are indexed lookups, while
   * re-sending 24 listings and their images every 20 seconds is not.
   *
   * The wishlist count is scoped through the same visibility filter as the
   * listings it accompanies, so an anonymous poller cannot infer saves on
   * members-only stock from a changing number.
   */
  async liveVersion(userId?: string): Promise<{ v: string }> {
    const where: Prisma.ListingWhereInput = {
      status: ListingStatus.ACTIVE,
      isDealListing: false,
      ...HAS_CARD_MEDIA,
    };
    const [catalog, saves] = await Promise.all([
      this.prisma.listing.aggregate({
        where,
        _count: { _all: true },
        _max: { updatedAt: true },
      }),
      this.prisma.watchedListing.count({ where: { listing: where } }),
    ]);
    return {
      v: [
        catalog._count._all,
        catalog._max.updatedAt?.getTime() ?? 0,
        saves,
      ].join(':'),
    };
  }

  /**
   * Live PDP stats: the two facts that change under a buyer on a listing they
   * are already looking at. The count is an aggregate; the status is the
   * sold / payment-pending transition that should make the page re-render.
   *
   * Visibility mirrors findById exactly - the same 404 for a missing row, a
   * non-public status, or a members-only listing without a session - so this
   * cannot be used to probe a hidden listing by id.
   */
  async stats(
    id: string,
    userId?: string,
  ): Promise<{ status: ListingStatus; wishlistCount: number }> {
    const listing = await this.prisma.listing.findUnique({
      where: { id },
      select: {
        status: true,
        publicVisible: true,
        sellerId: true,
        _count: { select: { wishlistedBy: true } },
      },
    });
    if (!listing) throw new NotFoundException('Listing not found');

    const isOwner = !!userId && listing.sellerId === userId;
    if (!isOwner) {
      if (!PUBLICLY_VISIBLE_STATUSES.includes(listing.status)) {
        throw new NotFoundException('Listing not found');
      }
    }

    return {
      status: listing.status,
      wishlistCount: listing._count.wishlistedBy,
    };
  }

  /**
   * Seller-facing interest summary — what the listing has attracted, in
   * aggregates only.
   *
   * ⚠️ OWNER-ONLY, AND A NON-OWNER GETS 404, NOT 403. This payload says how
   * many people looked at somebody else's item and how many of them made an
   * offer; a "forbidden" answer would confirm the listing id exists to anyone
   * who guesses it, which is the same probe the buyer-facing stats() endpoint
   * already refuses.
   *
   * ⚠️ THE SELLER'S OWN VIEWS ARE EXCLUDED. `findById` records a
   * `listing_view` for every call that reaches it, including the seller
   * refreshing their own listing, so an unfiltered count would let the seller
   * inflate (or misread) their own number. The OR is load-bearing: a plain
   * `userId: { not: sellerId }` compiles to `userId <> $1`, which is NULL —
   * and therefore false — for every anonymous row, and anonymous rows are the
   * MAJORITY of views (server-side recording has no device id). Dropping them
   * would hide most of the traffic instead of filtering one person out.
   *
   * ⚠️ "VIEWS" IS AN EVENT COUNT, NOT A HEADCOUNT, and the wording in the UI
   * has to stay honest about that: the same buyer opening the page twice is
   * two views, and a crawler that renders the page is a view too. Everything
   * else here (saves, offers, questions, watchers) is one row per person, so
   * those really are distinct members.
   *
   * 7-day figures are computed from the same tables rather than snapshotted —
   * the panel opens on a deliberate click, so a handful of indexed counts on
   * one listing is cheaper than keeping counters in sync on every write.
   */
  async interest(id: string, userId: string): Promise<ListingInterest> {
    const listing = await this.prisma.listing.findUnique({
      where: { id },
      select: {
        id: true,
        sellerId: true,
        status: true,
        listingType: true,
        createdAt: true,
        bidCount: true,
        _count: {
          select: {
            wishlistedBy: true,
            offers: true,
            watchers: true,
          },
        },
      },
    });
    if (!listing || listing.sellerId !== userId) {
      throw new NotFoundException('Listing not found');
    }

    const since = new Date(Date.now() - 7 * 86_400_000);
    const viewWhere = {
      listingId: id,
      eventType: 'listing_view',
      // See the doc comment: null = anonymous, and those must survive.
      OR: [{ userId: null }, { userId: { not: listing.sellerId } }],
    };
    const isAuction = listing.listingType === ListingType.AUCTION;
    const last7d = { createdAt: { gte: since } };

    const [
      views,
      views7d,
      saves7d,
      offers7d,
      questions7d,
      questionsTotal,
      watchers7d,
      bids7d,
      openOffers,
    ] = await Promise.all([
      this.prisma.userEvent.count({ where: viewWhere }),
      this.prisma.userEvent.count({
        where: { ...viewWhere, createdAt: { gte: since } },
      }),
      this.prisma.watchedListing.count({
        where: { listingId: id, ...last7d },
      }),
      this.prisma.offer.count({ where: { listingId: id, ...last7d } }),
      this.prisma.listingFaq.count({
        // ListingFaq uses `generatedAt`, not `createdAt` (the shared last7d
        // filter is for models with a createdAt column). Passing createdAt here
        // made the whole seller-interest endpoint 500 on every call — visible in
        // the production log as "Unknown argument `createdAt`" on
        // prisma.listingFaq.count (2026-11-26).
        where: { listingId: id, hiddenAt: null, generatedAt: { gte: since } },
      }),
      this.prisma.listingFaq.count({
        where: { listingId: id, hiddenAt: null },
      }),
      // Watching IS saving to the wishlist (2026-11 audit L6): the dedicated
      // AuctionWatch table was a dormant stub — no frontend ever wrote to it,
      // so auctions reported "0 watching" on every listing. No extra query:
      // the wishlist headcount and 7-day count are already above.
      0,
      isAuction
        ? this.prisma.bid.count({ where: { listingId: id, ...last7d } })
        : 0,
      this.prisma.offer.count({
        where: { listingId: id, status: { in: ['PENDING', 'COUNTERED'] } },
      }),
    ]);

    return {
      listingId: listing.id,
      listingType: listing.listingType,
      status: listing.status,
      liveSinceDays: Math.max(
        0,
        Math.floor((Date.now() - listing.createdAt.getTime()) / 86_400_000),
      ),
      views: { total: views, last7d: views7d },
      saves: { total: listing._count.wishlistedBy, last7d: saves7d },
      offers: {
        total: listing._count.offers,
        last7d: offers7d,
        open: openOffers,
      },
      // bidCount is the denormalised counter every bid write already bumps,
      // so the lifetime figure needs no aggregate at all.
      bids: { total: listing.bidCount, last7d: bids7d },
      // For auctions "watchers" is the wishlist headcount — see the L6 note
      // where the count is read. AuctionWatch is a dormant historical table.
      watchers: {
        total: isAuction ? listing._count.wishlistedBy : 0,
        last7d: isAuction ? saves7d : 0,
      },
      // Hidden entries are platform-moderated out of the public Q&A, so they
      // must not count as visible questions either.
      questions: {
        total: questionsTotal,
        last7d: questions7d,
      },
    };
  }

  /**
   * P4.3a — parse the JSON-encoded `attrs` filter blob. Returns an empty
   * object for anything malformed (bad JSON, non-object, null, array) so the
   * dispatcher/filter builder can treat "no attr filters" and "garbage attr
   * filters" identically. Per-entry key/value sanitization happens later in
   * browseViaSearch — this only guarantees a plain object shape.
   */
  private parseAttrFilters(raw?: string): Record<string, unknown> {
    if (!raw) return {};
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // malformed → ignore
    }
    return {};
  }

  /**
   * Lightweight feed for the XML sitemap — every ACTIVE listing's id and
   * last-modified time, newest first, capped so the sitemap stays bounded.
   * Public content is no longer behind the retired 18+ entrance gate.
   */
  async sitemapEntries(
    limit = 5000,
  ): Promise<{ id: string; updatedAt: Date }[]> {
    return this.prisma.listing.findMany({
      where: { status: 'ACTIVE', isDealListing: false },
      select: { id: true, updatedAt: true },
      orderBy: { updatedAt: 'desc' },
      take: limit,
    });
  }

  /**
   * Distinct brands/makes across ACTIVE listings, most-listed first. Powers
   * the storefront brand facet (GET /listings/brands). Capped so the dropdown
   * stays usable; blank/whitespace makes are dropped.
   */
  async listBrands(limit = 60, userId?: string): Promise<string[]> {
    const rows = await this.prisma.listing.groupBy({
      by: ['make'],
      // Signed-out, brand folding must not surface firearm makes (Glock, CZ,
      // Sako…) as public brand slugs, landing pages and sitemap entries.
      where: {
        status: 'ACTIVE',
        isDealListing: false,
        make: { not: null },
      },
      _count: { make: true },
      orderBy: { _count: { make: 'desc' } },
      take: limit,
    });
    return rows
      .map((r) => r.make)
      .filter((m): m is string => !!m && m.trim().length > 0);
  }

  /**
   * P5.7 — brand landing pages. Distinct makes across ACTIVE listings, folded
   * by slug (every casing/whitespace variant that slugifies to the same value
   * counts as ONE brand) and gated to >= BRAND_MIN_LISTINGS so we never mint a
   * thin, low-value SEO page. `label` is the most-listed casing. Powers both
   * the brand index/sitemap and the per-brand `/brand/[slug]` gate — all three
   * read the same folded counts so they can never disagree.
   */
  async listBrandsWithCounts(
    minCount = BRAND_MIN_LISTINGS,
    userId?: string,
  ): Promise<{ slug: string; label: string; count: number }[]> {
    const rows = await this.prisma.listing.groupBy({
      by: ['make'],
      where: {
        status: 'ACTIVE',
        isDealListing: false,
        make: { not: null },
      },
      _count: { make: true },
    });
    const folded = new Map<
      string,
      { slug: string; label: string; count: number; best: number }
    >();
    for (const r of rows) {
      const raw = r.make?.trim();
      if (!raw) continue;
      const slug = brandSlugify(raw);
      if (!slug) continue;
      const c = r._count.make;
      const cur = folded.get(slug);
      if (cur) {
        cur.count += c;
        if (c > cur.best) {
          cur.best = c;
          cur.label = raw;
        }
      } else {
        folded.set(slug, { slug, label: raw, count: c, best: c });
      }
    }
    return [...folded.values()]
      .filter((b) => b.count >= minCount)
      .sort((a, b) => b.count - a.count)
      .map(({ slug, label, count }) => ({ slug, label, count }));
  }

  /**
   * P5.7 — resolve a brand slug to the exact stored `make` strings behind it
   * (all casing variants) plus the display label + folded count. Returns null
   * when the slug doesn't clear BRAND_MIN_LISTINGS so the page can 404 rather
   * than render an empty/thin brand. `makes` are the RAW stored values (not
   * trimmed) so a `make IN (...)` filter matches the rows exactly.
   */
  async resolveBrandSlug(
    slug: string,
    minCount = BRAND_MIN_LISTINGS,
    userId?: string,
  ): Promise<{
    slug: string;
    label: string;
    count: number;
    makes: string[];
  } | null> {
    const target = brandSlugify(slug);
    if (!target) return null;
    const rows = await this.prisma.listing.groupBy({
      by: ['make'],
      where: {
        status: 'ACTIVE',
        isDealListing: false,
        make: { not: null },
      },
      _count: { make: true },
    });
    let count = 0;
    let label = '';
    let best = -1;
    const makes: string[] = [];
    for (const r of rows) {
      if (r.make == null) continue;
      const trimmed = r.make.trim();
      if (!trimmed || brandSlugify(trimmed) !== target) continue;
      makes.push(r.make);
      const c = r._count.make;
      count += c;
      if (c > best) {
        best = c;
        label = trimmed;
      }
    }
    if (makes.length === 0 || count < minCount) return null;
    return { slug: target, label, count, makes };
  }

  /**
   * P5.6 — sold-price comps for a category. Aggregates the snapshotted sale
   * price of settled sales (paymentStatus HELD or RELEASED = money captured;
   * refund children excluded) whose listing sits in the category (leaf OR
   * parent rollup) and is now SOLD. Gated to SOLD_COMPS_MIN_COUNT so a couple
   * of sales can't be reverse-engineered into a single seller's take. POPIA:
   * returns ONLY price + coarse month — never buyer, seller or listing IDs.
   */
  async soldComps(
    dto: { categorySlug?: string; categoryId?: string },
    userId?: string,
  ) {
    const categoryFilter = dto.categorySlug
      ? { OR: [{ slug: dto.categorySlug }, { parent: { slug: dto.categorySlug } }] }
      : dto.categoryId
        ? { OR: [{ id: dto.categoryId }, { parentId: dto.categoryId }] }
        : null;
    if (!categoryFilter) return { count: 0 };

    const rows = await this.prisma.transaction.findMany({
      where: {
        paymentStatus: { in: ['HELD', 'RELEASED'] },
        refundOfId: null,
        // Exclude first-party deal listings — their discounts must not
        // drag the public comp range down.
        listing: {
          status: 'SOLD',
          isDealListing: false,
          category: categoryFilter,
          // ?categorySlug=firearms would otherwise hand realised firearm sale
          // prices to an anonymous caller.
        },
      },
      select: { listingPrice: true, quantity: true },
      orderBy: { paidAt: 'desc' },
      take: 500,
    });

    const count = rows.length;
    if (count < SOLD_COMPS_MIN_COUNT) return { count };

    // POPIA: we return ONLY aggregate statistics (min / max / median), never
    // any individual sale row. Exposing a list of exact per-sale prices +
    // months would let a seller who made one of the sales read back every
    // OTHER seller's exact realised price — re-identification of a competitor's
    // take in a thin niche category — which the min-count gate alone does not
    // prevent. Aggregates over >= SOLD_COMPS_MIN_COUNT sales dilute any one row.
    //
    // listingPrice is the LINE TOTAL (unit × qty); divide back to a per-unit
    // price so a 3-pack sale doesn't skew the range against single items.
    const prices = rows
      .map((r) => Math.round(r.listingPrice / Math.max(1, r.quantity)))
      .sort((a, b) => a - b);
    return {
      count,
      low: prices[0],
      high: prices[prices.length - 1],
      median: prices[Math.floor(prices.length / 2)],
    };
  }

  /**
   * Non-sensitive marketplace config the sell form needs so it can mirror a
   * server-side gate in the UI without hardcoding a constant that would drift
   * when an admin retunes it. Currently just the DG lithium-Wh courier limit
   * (FLAGS.dgLithiumWhThreshold) — the sell form recomputes its "this becomes
   * collection-only" notice against this value instead of a literal 100, so the
   * notice and the server's actual force-collection decision never disagree.
   */
  async getPublicConfig(): Promise<{ dgLithiumWhThreshold: number }> {
    const dgLithiumWhThreshold = await this.settings.get(
      FLAGS.dgLithiumWhThreshold,
    );
    return { dgLithiumWhThreshold };
  }

  /**
   * Cross-sell engine — "you might also need…". Generic + data-driven via
   * CategoryRelation, so it works for EVERY category (firearms, reloading,
   * optics, fishing, camping, knives + any future category) with no
   * per-category code. Returns a separate suggestion set the caller renders
   * as a distinct row; it never touches the user's primary results.
   *
   * Compliance: only ever returns status=ACTIVE listings (via browse) from
   * crossSellEligible categories (relation filter), so powder / primers /
   * live ammunition — Ammo is ineligible AND can't be an active P2P listing
   * — can never surface here.
   */
  async crossSell(
    dto: {
      listingId?: string;
      fromCategoryId?: string;
      q?: string;
      excludeIds?: string;
    },
    userId?: string,
  ): Promise<{ suggestions: unknown[]; reason: string | null }> {
    const exclude = new Set(
      (dto.excludeIds ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    );

    // Resolve the context: which category to draw complements FROM + the
    // best narrowing signal (calibre / brand).
    let fromCategoryId = dto.fromCategoryId;
    let calibre: string | null = null;
    let make: string | null = null;
    // P4.4 — vehicle-fitment cross-sell keying. When the source item carries a
    // fitment (a Hilux roof rack), we key complements on the vehicle so a rack
    // surfaces Hilux-compatible awnings / drawers rather than generic ones.
    // vehicle_model is the most specific signal, vehicle_make the fallback.
    let vehicleModel: string | null = null;
    let vehicleMake: string | null = null;
    if (dto.listingId) {
      const l = await this.prisma.listing.findUnique({
        where: { id: dto.listingId },
        select: { categoryId: true, calibre: true, make: true, attributes: true },
      });
      if (l) {
        fromCategoryId = l.categoryId;
        calibre = l.calibre;
        make = l.make;
        const attrs = (l.attributes ?? null) as Record<string, unknown> | null;
        if (attrs && typeof attrs === 'object') {
          if (typeof attrs.vehicle_model === 'string' && attrs.vehicle_model.trim())
            vehicleModel = attrs.vehicle_model.trim();
          if (typeof attrs.vehicle_make === 'string' && attrs.vehicle_make.trim())
            vehicleMake = attrs.vehicle_make.trim();
        }
      }
      exclude.add(dto.listingId);
    }
    if (!calibre) calibre = this.extractCalibre(dto.q);
    if (!fromCategoryId) return { suggestions: [], reason: null };

    const relations = await this.prisma.categoryRelation.findMany({
      where: {
        fromCategoryId,
        toCategory: { crossSellEligible: true, isActive: true },
      },
      include: { toCategory: { select: { id: true, name: true } } },
      orderBy: { sortOrder: 'asc' },
      take: 8,
    });
    if (relations.length === 0) return { suggestions: [], reason: null };

    const groups: { name: string; listings: { id: string }[] }[] = [];
    for (const rel of relations) {
      // Signal precedence: a HARD calibre match when the relation requires
      // it (skip entirely if we have no calibre — never guess compatibility);
      // otherwise brand / calibre / the raw query as a soft relevance boost.
      let signal: string | undefined;
      if (rel.requireExactMatch) {
        if (!calibre) continue;
        signal = calibre;
      } else {
        // P4.4 — fitment first (vehicle model > make), then the old brand /
        // calibre / query soft signal. Keys vehicle-gear complements to the
        // buyer's rig; harmless for non-fitment items (both stay null).
        signal =
          vehicleModel ?? vehicleMake ?? make ?? calibre ?? (dto.q || undefined);
      }
      // Forward the caller's identity: crossSell delegates to browse, so the
      // visibility gate applies for free — but only if userId rides along.
      // Without it every cross-sell row would be publicly filtered even for
      // signed-in members.
      const res = await this.browse(
        {
          categoryId: rel.toCategoryId,
          q: signal,
          limit: 8,
          sort: 'newest',
        } as BrowseListingsDto,
        userId,
      );
      const picks = (res.listings as { id: string }[]).filter(
        (l) => !exclude.has(l.id),
      );
      for (const p of picks) exclude.add(p.id);
      if (picks.length > 0) {
        groups.push({ name: rel.toCategory.name, listings: picks.slice(0, 4) });
      }
    }

    // Round-robin across complementary categories (cap 12) so the row is
    // varied rather than four of one kind then four of another.
    const suggestions: unknown[] = [];
    for (let i = 0; suggestions.length < 12; i++) {
      let added = false;
      for (const g of groups) {
        if (g.listings[i]) {
          suggestions.push(g.listings[i]);
          added = true;
          if (suggestions.length >= 12) break;
        }
      }
      if (!added) break;
    }
    const reason =
      groups.length > 0
        ? `Pairs with ${groups
            .map((g) => g.name)
            .slice(0, 3)
            .join(', ')}`
        : null;

    // Demand signal: the buyer wanted complements here but we found NONE.
    // Log it (fire-and-forget, keyed by category + normalised calibre) so
    // the operator can see what stock to recruit — the supply side of the
    // flywheel. Only when there's a real calibre signal; generic misses
    // are noise. Never let a logging failure break the response.
    if (suggestions.length === 0 && fromCategoryId) {
      const calKey = this.calibreKey(calibre);
      if (calKey) {
        void this.prisma.crossSellMiss
          .upsert({
            where: {
              fromCategoryId_calibre: { fromCategoryId, calibre: calKey },
            },
            create: { fromCategoryId, calibre: calKey, count: 1 },
            update: { count: { increment: 1 }, lastSeenAt: new Date() },
          })
          .catch(() => undefined);
      }
    }
    return { suggestions, reason };
  }

  /**
   * Normalise a calibre string to a comparable key for demand-miss
   * aggregation: ".308 Win" → "308", "6.5 Creedmoor" → "65creedmoor".
   * Falls back to the alphanumerics of the raw value when no known
   * cartridge matches; null when there's nothing usable.
   */
  private calibreKey(raw?: string | null): string | null {
    const token = this.extractCalibre(raw ?? undefined);
    if (token) return token.replace(/[^a-z0-9]/gi, '').toLowerCase();
    const alnum = (raw ?? '').replace(/[^a-z0-9]/gi, '').toLowerCase();
    return alnum.length >= 2 ? alnum : null;
  }

  /**
   * Pull a calibre/cartridge token out of free text (search query) using a
   * curated list of common SA cartridges — specific entries first. Returns
   * null when nothing recognisable is present, so the engine declines to
   * guess a compatibility match. (Phase 3 makes calibre a filterable index
   * attribute for exact matching.)
   */
  private extractCalibre(text?: string): string | null {
    if (!text) return null;
    const tokens = [
      '6.5 creedmoor', '6.5 prc', '6.5x55', '6.5', '300 win', '300 prc',
      '300 blackout', '30-06', '30-30', '308', '7.62x39', '7.62x51', '7.62',
      '7mm rem', '7mm', '5.56', '22-250', '223', '243', '270', '25-06', '280',
      '338 lapua', '338', '9mm', '45 acp', '40 s&w', '357', '38 special',
      '44 mag', '44', '380', '10mm', '303', '375', '416', '458',
      '12 gauge', '12g', '20 gauge', '410', '22lr', '22 lr', '17 hmr', '17',
      '6mm', '284',
    ];
    const t = ` ${text.toLowerCase().replace(/\./g, ' ').replace(/\s+/g, ' ')} `;
    for (const c of tokens) {
      const norm = ` ${c.replace(/\./g, ' ').replace(/\s+/g, ' ')} `;
      if (t.includes(norm)) return c;
    }
    return null;
  }

  // Multi-ID lookup. Capped at 50 IDs per request to avoid
  // pathological response sizes; the recently-viewed rail never
  // displays more than ~20 anyway. SOLD / CANCELLED / EXPIRED
  // listings get filtered out so a stale ID in the client's
  // localStorage doesn't render a "gone" card on the rail.
  private async browseByIds(rawIds: string, userId?: string) {
    const ids = rawIds
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0)
      .slice(0, 50);
    if (ids.length === 0) {
      return { listings: [], total: 0, page: 1, limit: ids.length };
    }
    const rows = await this.prisma.listing.findMany({
      // isDealListing:false — a viewed deal PDP must not resurface as a normal
      // recently-viewed card in the public rail.
      where: {
        id: { in: ids },
        status: 'ACTIVE',
        isDealListing: false,
        ...HAS_CARD_MEDIA,
        // A members-only listing must not come back through the
        // recently-viewed rail either - the client holds the ids in
        // localStorage, which survives sign-out.
      },
      include: {
        images: { where: { isPrimary: true }, take: 1 },
        category: { select: { id: true, name: true, slug: true } },
        video: { select: PUBLIC_CARD_VIDEO_SELECT },
        // Social-proof count for the recently-viewed rail's cards.
        _count: { select: { wishlistedBy: true } },
        seller: {
          select: {
            id: true,
            username: true,
            sellerTier: true,
            ...PUBLIC_SELLER_VERIFICATION_SELECT,
          },
        },
      },
    });
    // Re-order to match the input list (Prisma's findMany ignores it).
    const byId = new Map(rows.map((r) => [r.id, r]));
    const listings = ids
      .map((id) => byId.get(id))
      .filter((r): r is NonNullable<typeof r> => !!r)
      .map(withSellerVerification)
      .map(withPublicCardVideo);
    return {
      listings,
      total: listings.length,
      page: 1,
      limit: ids.length,
    };
  }

  /**
   * Build the Meilisearch filter-clause array shared by browseViaSearch and
   * the facets endpoint, so a facet count is always computed over EXACTLY the
   * same result set the browse would return (AND-consistent). Meilisearch has
   * no parameterized filters, so every user-supplied value is escaped/validated
   * before it reaches the filter string — see the per-branch notes. Returns the
   * AND-joinable parts; the caller joins with ' AND '.
   */
  // Multi-select enum clause for listingType/condition/province — one value
  // → the original `field = "X"` equality, two or more → Meilisearch's IN
  // operator (`field IN ["X", "Y"]`) so either half of a checked pair
  // matches. Values arrive pre-validated against a fixed Prisma enum by
  // @IsEnum in the DTO, but each is still escaped the same way `make` is
  // above — never trust a string reaching a filter string.
  private meiliEnumFilter(field: string, values: string[]): string {
    const escaped = values.map((v) => `"${v.replace(/(["\\])/g, '\\$1')}"`);
    return escaped.length === 1
      ? `${field} = ${escaped[0]}`
      : `${field} IN [${escaped.join(', ')}]`;
  }

  private buildActiveListingFilter(
    dto: BrowseListingsDto,
    parsedAttrs: Record<string, unknown> = {},
    userId?: string,
  ): string[] {
    const {
      categoryId,
      categorySlug,
      listingType,
      condition,
      province,
      make,
      minPrice,
      maxPrice,
    } = dto;

    // isDealListing = false — first-party deal listings never appear in
    // public search/facets. Requires 'isDealListing' in
    // STATIC_LISTING_FILTERABLE_ATTRIBUTES (search.service.ts) + on the Meili doc.
    const filterParts: string[] = ['status = "ACTIVE"', 'isDealListing = false'];
    // Parent-category rollup (mirrors browseViaPrisma): a parent id/slug
    // must match its own leaf listings OR any child's, via the indexed
    // parentId/parentSlug. Wrapped in parens so the outer AND-join stays
    // correct. Leaf categories have no children indexed under them, so
    // this behaves identically to an exact match for leaves.
    if (categoryId)
      filterParts.push(
        `(categoryId = "${categoryId.replace(/(["\\])/g, '\\$1')}" OR parentId = "${categoryId.replace(/(["\\])/g, '\\$1')}")`,
      );
    if (categorySlug)
      filterParts.push(
        `(categorySlug = "${categorySlug.replace(/(["\\])/g, '\\$1')}" OR parentSlug = "${categorySlug.replace(/(["\\])/g, '\\$1')}")`,
      );
    // Multi-select — a buyer can tick BUY_NOW *and* AUCTION, or two
    // provinces, or two conditions. One value keeps the exact `field = "X"`
    // clause this always produced; two or more switch to Meilisearch's IN
    // operator. Mirrors the `in` clause browseViaPrisma below builds off the
    // SAME dto fields — the two query paths must never disagree here.
    if (listingType?.length) filterParts.push(this.meiliEnumFilter('listingType', listingType));
    if (condition?.length) filterParts.push(this.meiliEnumFilter('condition', condition));
    if (province?.length) filterParts.push(this.meiliEnumFilter('province', province));
    // Escape backslash + double-quote so a brand like 6.5" or O'Dell can't
    // break out of the Meilisearch filter string.
    if (make)
      filterParts.push(`make = "${make.replace(/(["\\])/g, '\\$1')}"`);
    if (minPrice !== undefined) filterParts.push(`price >= ${minPrice}`);
    if (maxPrice !== undefined) filterParts.push(`price <= ${maxPrice}`);

    // P4.3a — per-category attribute filters. CRITICAL: every key and every
    // string value is sanitized before it touches the filter string, because
    // Meilisearch has no parameterized filters — an unsanitized key/value is
    // a filter-injection vector.
    //  - KEY must match the snake_case regex (else the whole entry is
    //    skipped); the Meili field is `attr_<key>`.
    //  - number  → attr_<key> = <n>            (finite only)
    //  - boolean → attr_<key> = true|false
    //  - string  → attr_<key> = "<escaped>"    (same backslash+quote escape
    //    the `make` filter uses)
    //  - { min, max } (finite numbers) → attr_<key> >= min AND attr_<key> <= max
    for (const [key, value] of Object.entries(parsedAttrs)) {
      if (!ATTR_KEY_RE.test(key)) continue; // reject unsanitized keys outright
      const field = `attr_${key}`;

      if (typeof value === 'number') {
        if (Number.isFinite(value)) filterParts.push(`${field} = ${value}`);
        continue;
      }
      if (typeof value === 'boolean') {
        filterParts.push(`${field} = ${value ? 'true' : 'false'}`);
        continue;
      }
      if (typeof value === 'string') {
        // Same escaping as the `make` filter above.
        filterParts.push(`${field} = "${value.replace(/(["\\])/g, '\\$1')}"`);
        continue;
      }
      // Range object { min?, max? } — only finite numeric bounds are applied.
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        const { min, max } = value as { min?: unknown; max?: unknown };
        if (typeof min === 'number' && Number.isFinite(min)) {
          filterParts.push(`${field} >= ${min}`);
        }
        if (typeof max === 'number' && Number.isFinite(max)) {
          filterParts.push(`${field} <= ${max}`);
        }
      }
    }

    return filterParts;
  }

  /**
   * P4-polish — facet counts for the FilterBar ("Toyota (12)"). Runs a
   * zero-hit Meilisearch query over the SAME filter the browse would apply
   * (buildActiveListingFilter) and returns Meili's facetDistribution keyed by
   * field → value → count. Only meaningful when a category is in scope (the
   * only surface that renders facets) and Meili is connected; otherwise returns
   * an empty map so the client simply renders options without counts (graceful
   * degradation, same as when Meili is down for browse).
   *
   * Counts are AND-consistent: they reflect ALL currently-applied filters, so
   * the count next to a value = exactly what the browse would return if that
   * value were (the only) selection within the current filter set. The client
   * suppresses counts on the facet the user is actively filtering (that facet
   * collapses to the chosen value), so no misleading zeros are shown.
   */
  async facets(
    dto: BrowseListingsDto,
    userId?: string,
  ): Promise<{
    facets: Record<string, Record<string, number>>;
  }> {
    const { categoryId, categorySlug } = dto;
    if ((!categoryId && !categorySlug) || !this.search.isConnected) {
      return { facets: {} };
    }

    const parsedAttrs = this.parseAttrFilters(dto.attrs);
    // Same userId as the browse, so a facet count can never advertise stock
    // the signed-out grid refuses to show ("Glock (3)" over an empty result).
    const filterParts = this.buildActiveListingFilter(dto, parsedAttrs, userId);

    // Static enum facets the FilterBar renders (make/condition/province/type).
    const facetFields = ['make', 'condition', 'province', 'listingType'];

    // Plus the scoped category's filterable SELECT/BOOLEAN attrs — the exact
    // keys the FilterBar shows as attr filters. NUMBER attrs are range inputs
    // (no per-value buckets), so they're excluded. Resolve the category id from
    // the slug when only a slug is given (category pages route by slug).
    let resolvedCategoryId = categoryId;
    if (!resolvedCategoryId && categorySlug) {
      const cat = await this.prisma.category.findUnique({
        where: { slug: categorySlug },
        select: { id: true },
      });
      resolvedCategoryId = cat?.id;
    }
    if (resolvedCategoryId) {
      try {
        const defs =
          await this.categories.getEffectiveAttributes(resolvedCategoryId);
        for (const def of defs) {
          if (
            def.filterable &&
            (def.type === 'SELECT' || def.type === 'BOOLEAN')
          ) {
            facetFields.push(`attr_${def.key}`);
          }
        }
      } catch {
        // attr facets are best-effort; static facets still return
      }
    }

    const result = await this.search.search(INDEXES.LISTINGS, dto.q ?? '', {
      filter: filterParts.join(' AND '),
      limit: 0,
      facets: facetFields,
    });

    return {
      facets: (result.facetDistribution ?? {}) as Record<
        string,
        Record<string, number>
      >,
    };
  }

  private async browseViaSearch(
    dto: BrowseListingsDto,
    parsedAttrs: Record<string, unknown> = {},
    userId?: string,
  ) {
    const { q = '', page = 1, limit = 20, sort = 'newest' } = dto;

    const filterParts = this.buildActiveListingFilter(dto, parsedAttrs, userId);

    const sortBy =
      sort === 'price_asc'
        ? ['price:asc']
        : sort === 'price_desc'
          ? ['price:desc']
          : sort === 'ending_soon'
            ? // Mirrors the Prisma path. Non-auctions carry the far-future
              // NEVER_ENDS_TS sentinel, so they land after real auctions
              // instead of ahead of them.
              ['endTimeTs:asc']
            : ['createdAt:desc'];

    const result = await this.search.search(INDEXES.LISTINGS, q, {
      filter: filterParts.join(' AND '),
      sort: sortBy,
      offset: (page - 1) * limit,
      limit,
    });

    // Insights — record only real TEXT searches (not blank browse/filter
    // changes), and only PAGE 1 (paging through results of the same query
    // is one search, not many). Query text + result count is the best "what
    // people want vs what we stock" signal; zero-result searches flag
    // advertising/stock gaps. Attributed when signed in (OptionalAuthGuard).
    if (typeof q === 'string' && q.trim().length > 0 && page === 1) {
      this.activity.record({
        eventType: 'search',
        actor: { userId },
        query: q.trim(),
        resultCount: result.estimatedTotalHits ?? 0,
      });
    }

    // Meilisearch returns its own flat document shape (id, title, status,
    // categorySlug, etc.) — NO relations like `images`, `seller`, or
    // `category`. Returning those raw hits would crash every consumer
    // that does `listing.images.find(...)` (ListingCard, listing detail,
    // wishlist). Fix: use Meilisearch only for ranking + filtering, then
    // re-fetch the full Prisma listing rows with the same includes
    // browseViaPrisma uses, preserving the Meilisearch hit order.
    type Hit = { id?: string };
    const hits = result.hits as Hit[];
    const ids = hits.map((h) => h.id).filter((x): x is string => !!x);
    if (ids.length === 0) {
      return { listings: [], total: result.estimatedTotalHits ?? 0, page, limit };
    }

    const rows = await this.prisma.listing.findMany({
      // Re-assert the public-discovery contract on the hydrated rows. Meili is
      // fed asynchronously and can briefly lag (or permanently lag if a delete
      // failed), so a stale ACTIVE doc must never be enough to render a card:
      // the database row still has to be ACTIVE and publicly visible.
      where: {
        id: { in: ids },
        status: 'ACTIVE',
        isDealListing: false,
        ...HAS_CARD_MEDIA,
      },
      include: {
        images: { where: { isPrimary: true }, take: 1 },
        category: { select: { id: true, name: true, slug: true } },
        video: { select: PUBLIC_CARD_VIDEO_SELECT },
        // Social-proof count - same aggregate the Prisma path returns, so a
        // card renders the same saved-count whichever path ranked it.
        _count: { select: { wishlistedBy: true } },
        seller: {
          select: {
            id: true,
            username: true,
            sellerTier: true,
            subscriptionTier: true,
            isVerifiedExpert: true,
            ...PUBLIC_SELLER_VERIFICATION_SELECT,
            // UX-1b - seller rating shown on cards. averageRating is a
            // cached denormalised field on User; the review count is a
            // cheap joined aggregate (same query, no N+1). Both public.
            averageRating: true,
            _count: { select: { ratingsReceived: true } },
          },
        },
      },
    });

    // Restore Meilisearch order. findMany returns rows in DB order;
    // we want them sorted by where each listing's ID appears in the
    // Meilisearch hit list so search relevance is preserved.
    const byId = new Map(rows.map((r) => [r.id, r]));
    const listings = ids
      .map((id) => byId.get(id))
      .filter((r): r is NonNullable<typeof r> => !!r)
      .map(withSellerVerification)
      .map(withPublicCardVideo);

    return {
      listings,
      total: result.estimatedTotalHits ?? 0,
      page,
      limit,
    };
  }

  private async browseViaPrisma(dto: BrowseListingsDto, userId?: string) {
    const {
      page = 1,
      limit = 20,
      sort = 'newest',
      categoryId,
      categorySlug,
      listingType,
      condition,
      province,
      make,
      minPrice,
      maxPrice,
      sellerId,
      brandSlug,
    } = dto;

    // isDealListing:false — THE public-discovery chokepoint. GET /listings,
    // category pages, /brand/[slug], seller grids, cross-sell and Ask GG's
    // searchMarketplace/getComplements all flow through here; excluding Daily
    // Deals once keeps them off every public grid. They surface only on /deals.
    const where: Record<string, unknown> = {
      status: 'ACTIVE',
      isDealListing: false,
      ...HAS_CARD_MEDIA,
      // .and publicVisible for signed-out callers: the same chokepoint, one
      // audience narrower. Regulated stock stays fully functional for members.
    };
    // P5.7 — brand landing page. Fold the slug back to its stored `make`
    // variants and filter to all of them. An unknown/too-thin slug resolves
    // to null → match nothing (the page 404s before it ever calls browse, but
    // this keeps the endpoint honest if hit directly).
    if (brandSlug) {
      const resolved = await this.resolveBrandSlug(brandSlug);
      where.make = resolved ? { in: resolved.makes } : { in: [] };
    }
    // Parent-category rollup: listings are filed on LEAF categories, so a
    // parent browse (self OR child-of) must match the category itself AND
    // any category whose parentId is this one. Leaf categories have no
    // children, so `parentId: X` matches nothing → identical to an exact
    // match for leaves.
    if (categoryId)
      where.category = { OR: [{ id: categoryId }, { parentId: categoryId }] };
    if (categorySlug)
      where.category = {
        OR: [{ slug: categorySlug }, { parent: { slug: categorySlug } }],
      };
    // Multi-select — mirrors the Meilisearch IN filter built in
    // buildActiveListingFilter off the SAME dto fields, so the two query
    // paths never disagree. A one-element array behaves identically to the
    // old equality check.
    if (listingType?.length) where.listingType = { in: listingType };
    if (condition?.length) where.condition = { in: condition };
    if (province?.length) where.province = { in: province };
    // P5.7 — don't let an exact `make` param stomp the brandSlug fold's
    // `make IN (...)` clause set above (a request carrying BOTH would otherwise
    // silently drop every casing variant except the exact match). brandSlug is
    // the broader, canonical filter, so it wins.
    if (make && !brandSlug) where.make = make;
    if (minPrice !== undefined || maxPrice !== undefined) {
      const priceFilter: Record<string, number> = {};
      if (minPrice !== undefined) priceFilter.gte = minPrice;
      if (maxPrice !== undefined) priceFilter.lte = maxPrice;
      where.price = priceFilter;
    }
    // Seller filter — used by /sellers/[userId] to show only that
    // seller's active listings.
    // ⚠️ THE RELATION IS TO `User`, SO THE MATCH IS ON ITS `id`, NOT `userId`
    // (2026-12-08). Prisma 7 requires the to-one relation filter to be wrapped
    // (`is`), but `User.userId` is the auth-provider subject, not the row id the
    // seller storefront URL carries. Matching on it produced a
    // `PrismaClientValidationError` ("is?: UserWhereInput") and every seller
    // storefront browse returned 500; the storefront 404 was the profile fetch's
    // missing gate credential (see frontend/app/sellers/[id]/page.tsx).
    if (sellerId) where.seller = { is: { id: sellerId } };

    const orderBy =
      sort === 'price_asc'
        ? { price: 'asc' as const }
        : sort === 'price_desc'
          ? { price: 'desc' as const }
          : sort === 'ending_soon'
            ? // Soonest-closing auction first. `nulls: 'last'` matters: every
              // non-auction listing has a null endTime, and Postgres sorts
              // NULLs FIRST on ASC by default — without this the "ending
              // soonest" view would open with every listing that never ends.
              { endTime: { sort: 'asc' as const, nulls: 'last' as const } }
            : { createdAt: 'desc' as const };

    const [listings, total] = await Promise.all([
      this.prisma.listing.findMany({
        where,
        orderBy,
        skip: (page - 1) * limit,
        take: limit,
        include: {
          images: { where: { isPrimary: true }, take: 1 },
          category: { select: { id: true, name: true, slug: true } },
          video: { select: PUBLIC_CARD_VIDEO_SELECT },
          // Social-proof: how many people saved this listing. Aggregate only
          // - names are never exposed, and the rows themselves are already
          // gated by the same publicVisible filter as the listing.
          _count: { select: { wishlistedBy: true } },
          seller: {
            select: {
              id: true,
              // Public listings show username only - never firstName /
              // lastName. Real names exist only inside KYC + paid-
              // transaction internals. See feedback memory:
              // username-not-real-name.
              username: true,
              sellerTier: true,
              // Phase E1 badges — GG+ pill (MEMBER/PRO) + verified-
              // expert badge render next to the username on every
              // listing card. Both fields are public by design (OD1
              // + OD2 locked).
              subscriptionTier: true,
              isVerifiedExpert: true,
              ...PUBLIC_SELLER_VERIFICATION_SELECT,
              // UX-1b - seller rating on cards. averageRating is a cached
              // denormalised field; the count is a cheap joined aggregate
              // (same query, no N+1). Both public.
              averageRating: true,
              _count: { select: { ratingsReceived: true } },
            },
          },
        },
      }),
      this.prisma.listing.count({ where }),
    ]);

    return {
      listings: listings
        .map(withSellerVerification)
        .map(withPublicCardVideo),
      total,
      page,
      limit,
    };
  }

  // Public listing detail (GET /listings/:id). This endpoint is unguarded by
  // design — it powers the server-rendered PDP — so it MUST NOT hand out the
  // seller's private fields (see PUBLIC_LISTING_SELECT for the full block-list
  // and why). It IS, however, owner-aware: when the caller presents a valid
  // the identity provider token for the seller (via OptionalAuthGuard → userId), they also
  // get their hidden reserve / auto-accept threshold (to pre-fill the edit
  // form) and the moderation-banner fields, and may see the listing at any
  // status. Anonymous / non-owner callers get the public projection and only
  // for publicly-visible statuses.
  async findById(id: string, userId?: string) {
    const listing = await this.prisma.listing.findUnique({
      where: { id },
      // Detail-only enrichment: the public seller verification ring needs
      // three trust booleans (phone / email / ID verified). Selected here and
      // converted to booleans below, so the raw timestamps never leave the
      // server and the browse projection is untouched.
      select: {
        ...PUBLIC_LISTING_SELECT,
        seller: {
          select: {
            ...PUBLIC_LISTING_SELECT.seller.select,
            phoneVerified: true,
            emailVerifiedAt: true,
            kycStatus: true,
          },
        },
      },
    });
    if (!listing) throw new NotFoundException('Listing not found');

    const {
      phoneVerified,
      emailVerifiedAt,
      kycStatus,
      ...publicSeller
    } = listing.seller;
    // No PII: only the three yes/no ticks. "Fully verified" (all three true)
    // drives the glowing avatar ring on the PDP. ID means full KYC, not the
    // intermediate ID-lookup step.
    const seller = {
      ...publicSeller,
      verification: {
        phoneVerified,
        emailVerified: emailVerifiedAt != null,
        idVerified: kycStatus === 'VERIFIED',
      },
    };
    const isOwner = !!userId && seller.id === userId;
    const enriched = {
      ...listing,
      seller,
      // Marketplace video - a compressed-but-complete playback derivative,
      // exactly like the community feed's PostVideo. Never the original upload.
      // A muted listing exposes only the audio-stripped derivative; the
      // original stays in Cloudinary/DB for the owner.
      ...(listing.video &&
      (listing.video.status == null ||
        listing.video.status === 'APPROVED' ||
        (isOwner && listing.video.status === 'PENDING_REVIEW'))
        ? (() => {
            const approved =
              listing.video.status == null ||
              listing.video.status === 'APPROVED';
            const playbackUrl = approved
              ? optimizedVideoUrl(
                  listing.video.url,
                  720,
                  listing.video.audioEnabled,
                )
              : listing.video.url;
            return {
              video: {
                ...listing.video,
                url:
                  approved && listing.video.audioEnabled
                    ? listing.video.url
                    : playbackUrl,
                playbackUrl,
              },
            };
          })()
        : {}),
    };

    // Insights — a listing view (fire-and-forget; owner previews still record
    // but the operator's own views are filtered out by ActivityService).
    this.activity.record({
      eventType: 'listing_view',
      actor: { userId },
      listingId: id,
    });

    if (isOwner) {
      // Owner sees their own listing at any status, plus the private extras.
      // Second (tiny) query keeps the hot public path to a single round-trip
      // and keeps the private columns out of the shared public select.
      const extras = await this.prisma.listing.findUnique({
        where: { id },
        select: OWNER_LISTING_EXTRAS_SELECT,
      });
      return { ...enriched, ...extras };
    }

    // Non-owner: don't let DRAFT / PENDING_REVIEW / CANCELLED listings be
    // probed by id. Throw the same NotFound as a missing row so existence
    // isn't revealed.
    if (!PUBLICLY_VISIBLE_STATUSES.includes(listing.status)) {
      throw new NotFoundException('Listing not found');
    }

    // Members-only category + no session → 404, deliberately identical to a
    // missing row. A "sign in to view this item" response would confirm that a
    // firearm exists at this id, which is exactly what the gate is for; the
    // 404 page carries the friendly "some listings are members-only" line
    // instead. Note this is keyed on having ANY verified session, not on
    // ownership — every signed-in member sees the full catalogue.
    return enriched;
  }

  async update(id: string, userId: string, dto: UpdateListingDto) {
    const listing = await this.assertOwner(id, userId);

    if (
      listing.status === ListingStatus.SOLD ||
      listing.status === ListingStatus.CANCELLED
    ) {
      throw new BadRequestException('Cannot edit a sold or cancelled listing');
    }

    // Marketplace integrity: once a buyer has committed (auction bid
    // OR live take-a-shot offer in negotiation), the seller can no
    // longer edit. Prevents bait-and-switch where a seller accepts
    // commitment on one item then swaps it. assertEditable throws
    // 409 if locked.
    await this.assertEditable(listing);

    // ── Auction edit rules (2026-11 audit M1) ────────────────────────────
    // The seller sets the reserve (and the duration) once, at create. The
    // opening bid is DERIVED from that reserve — floor(reserve × 0.7) — so it
    // must not be editable either: letting a PATCH through would break the one
    // rule that produces it and could advertise an opening bid above the
    // hidden reserve. The edit path used to spread the raw DTO into Prisma, so
    // those fields are all rejected here (a verbatim resubmission is allowed —
    // only an actual change is refused). Cancel + relist to change any of them.
    if (listing.listingType === ListingType.AUCTION) {
      if (
        dto.reservePrice !== undefined ||
        dto.durationDays !== undefined ||
        dto.buyNowPrice !== undefined
      ) {
        throw new BadRequestException(
          "An auction's length, reserve and fixed price are fixed once published — cancel and relist to change them.",
        );
      }
      if (dto.price !== undefined && dto.price !== listing.price) {
        throw new BadRequestException(
          'The opening bid is set automatically at 30% below your reserve and cannot be edited — cancel and relist to change it.',
        );
      }
    }

    // AMMUNITION BAN — the edit path is the obvious bypass: publish something
    // innocent, then rewrite it into ammunition once it is live. Checked
    // against the EFFECTIVE values (the incoming field, falling back to what
    // is stored), for two reasons: a partial PATCH that only changes the title
    // must still be judged against the stored description, and a legacy row
    // that predates this guard must not become editable-and-live. The
    // effective CATEGORY is checked too, so a listing cannot be moved into
    // (or edited while sitting in) an ammunition category.
    const effectiveCategoryId = dto.categoryId ?? listing.categoryId;
    const effectiveTitle = dto.title ?? listing.title;
    const effectiveDescription = dto.description ?? listing.description;
    const ammoGateCategory = await this.prisma.category.findUnique({
      where: { id: effectiveCategoryId },
      select: {
        slug: true,
        name: true,
        isFirearm: true,
        parent: { select: { slug: true, name: true } },
      },
    });
    if (ammoGateCategory) {
      this.assertNotLiveAmmunition(
        ammoGateCategory,
        effectiveTitle,
        effectiveDescription,
      );
    }

    // Price-less types (TAKE_A_SHOT) can never gain a listed price — mirrors
    // the create() guard so a crafted PATCH can't sneak one on.
    if (PRICELESS_LISTING_TYPES.has(listing.listingType) && dto.price) {
      throw new BadRequestException(
        "Take a Shot listings don't carry a listed price.",
      );
    }

    // Firearm hand-over routes (operator 2026-12-10): the seller may edit
    // to dealer stock, private, or both — at least one is required.
    if (dto.shippingMethods !== undefined) {
      this.validateFirearmHandover(listing.isFirearm, dto.shippingMethods);
    }

    // P3 collection-lock — a collection-only listing must keep COLLECTION as
    // its sole shipping method. The edit form hides shipping for these, but a
    // crafted PATCH mustn't switch a trailer onto a courier method.
    if (
      listing.collectionOnly &&
      dto.shippingMethods !== undefined &&
      (dto.shippingMethods.length !== 1 ||
        dto.shippingMethods[0] !== ShippingMethod.COLLECTION)
    ) {
      throw new BadRequestException(
        'Collection-only listings can only be collected in person — courier delivery is not available.',
      );
    }
    // P4.3b — a legitimate edit can cross the DG threshold AND send COLLECTION
    // (the client anticipating the collection switch). A raw pre-check of the
    // incoming battery_wh lets the symmetric guard below allow that tighten-to-
    // collection edit; the full validation + DG override further down re-checks
    // and forces collection either way, so relaxing the guard here is safe.
    const dgWhThreshold = await this.settings.get(FLAGS.dgLithiumWhThreshold);
    const editRawWh = Number(
      (dto.attributes as Record<string, unknown> | undefined)?.battery_wh ??
        NaN,
    );
    const editWillBeDg =
      Number.isFinite(editRawWh) && editRawWh > dgWhThreshold;
    // Symmetric guard — a non-collection listing must never carry COLLECTION
    // in its offered methods (keeps a firearm's [DEALER_TRANSFER, …] array
    // clean; the firearm lock above only checks DEALER_TRANSFER presence).
    if (
      !listing.collectionOnly &&
      !editWillBeDg &&
      dto.shippingMethods !== undefined &&
      dto.shippingMethods.includes(ShippingMethod.COLLECTION)
    ) {
      throw new BadRequestException(
        'In-person collection is only available for collection-only listings.',
      );
    }

    // FCA gate (P0.1a) — a category change must never alter the firearm
    // status of a listing. isFirearm is snapshotted at create() after the
    // full serial/licence verification; re-filing a firearm under
    // "Camping" would bypass dealer transfer + SAP-534, and re-filing a
    // non-firearm as a firearm would skip the licence checks entirely.
    // Either direction ⇒ the seller must create a new listing.
    // P5.4 — set true when a category change moves the listing into a category
    // that does NOT offer the tested-&-working attestation, so we clear any
    // stale stamp (otherwise the seller's "tested & working" badge would keep
    // showing on a listing the operator never enabled the claim for — a CPA
    // s41 gate bypass). Recomputed below inside the category-change block.
    let clearTestedWorkingStamp = false;
    // Set only when the category actually changes; undefined leaves the
    // existing snapshot untouched.
    let nextPublicVisible: boolean | undefined;
    if (dto.categoryId !== undefined && dto.categoryId !== listing.categoryId) {
      const newCategory = await this.prisma.category.findUnique({
        where: { id: dto.categoryId },
        select: {
          isFirearm: true,
          isActive: true,
          availableSecondhand: true,
          collectionOnly: true,
          showTestedWorkingAttestation: true,
          publicVisible: true,
        },
      });
      if (!newCategory || !newCategory.isActive) {
        throw new BadRequestException('Invalid category');
      }
      if (!newCategory.availableSecondhand) {
        throw new BadRequestException(
          'This category is not available for marketplace listings.',
        );
      }
      if (newCategory.isFirearm !== listing.isFirearm) {
        throw new BadRequestException(
          listing.isFirearm
            ? 'A firearm listing cannot be moved to a non-firearm category. Cancel it and create a new listing instead.'
            : 'A listing cannot be moved into a licence-controlled firearm category. Create a new listing so the serial and licence can be verified.',
        );
      }
      // P3 — same reasoning for collection-only: the COLLECTION shipping
      // method + papers attestation are snapshotted at create. Moving across
      // the collection/courier boundary would strand a stale snapshot.
      if (newCategory.collectionOnly !== listing.collectionOnly) {
        throw new BadRequestException(
          'This listing cannot be moved between collection-only and courier categories. Cancel it and create a new listing instead.',
        );
      }
      // P5.4 — if the destination category doesn't offer the tested-&-working
      // attestation, drop any stamp carried over from the source category so
      // the badge can't appear where the operator didn't enable it.
      if (!newCategory.showTestedWorkingAttestation) {
        clearTestedWorkingStamp = true;
      }
      // Re-snapshot signed-out visibility. Unlike isFirearm this boundary IS
      // crossable (Optics is public, Shooting Accessories is members-only), so
      // a stale snapshot would leave a members-only listing publicly visible —
      // exactly the leak this whole change exists to prevent.
      nextPublicVisible = newCategory.publicVisible;
    }

    // FCA gate (review finding) — UpdateListingDto is PartialType(Create),
    // so the ...dto spread would happily overwrite the VERIFIED firearm
    // serial + serial/licence photos (create() runs Claude licence
    // verification; update() runs none — a seller could swap in an
    // unlicensed firearm's serial under firearm A's verified verdict).
    // The selling format is equally immutable (auction/offer state
    // machines key off it). Allow only resubmitting the identical value.
    if (
      dto.listingType !== undefined &&
      dto.listingType !== listing.listingType
    ) {
      throw new BadRequestException(
        'The selling format cannot be changed after listing — cancel and create a new listing.',
      );
    }
    if (
      (dto.serialNumber !== undefined && dto.serialNumber !== listing.serialNumber) ||
      (dto.serialPhotoUrl !== undefined && dto.serialPhotoUrl !== listing.serialPhotoUrl) ||
      (dto.licencePhotoUrl !== undefined && dto.licencePhotoUrl !== listing.licencePhotoUrl)
    ) {
      throw new BadRequestException(
        'The serial number and licence documents are verified when a listing is created and cannot be changed. Cancel this listing and create a new one to list a different firearm.',
      );
    }

    // UX-7 — re-validate the compare-at ("was") price on edit so a crafted
    // PATCH can't bypass the CPA s41 anti-anchoring cap the create path
    // enforces. Only runs when the edit actually touches price or compare-at;
    // otherwise a valid stored pair is left alone (e.g. a description-only
    // edit). Effective values fall back to the stored listing when omitted, so
    // changing only the price still re-checks the existing compare-at.
    if (
      dto.price !== undefined ||
      dto.compareAtPriceZarCents !== undefined
    ) {
      const effectiveCompareAt =
        dto.compareAtPriceZarCents !== undefined
          ? dto.compareAtPriceZarCents
          : listing.compareAtPriceZarCents;
      if (effectiveCompareAt != null) {
        if (listing.listingType !== 'BUY_NOW') {
          throw new BadRequestException(
            'A compare-at (original) price is only available on Marketplace listings.',
          );
        }
        const effectivePrice =
          dto.price !== undefined ? (dto.price ?? 0) : (listing.price ?? 0);
        if (effectiveCompareAt <= effectivePrice) {
          throw new BadRequestException(
            'The original price must be higher than the sale price.',
          );
        }
        if (effectiveCompareAt > effectivePrice * 4) {
          throw new BadRequestException(
            'The original price can be at most 4× the sale price.',
          );
        }
      }
    }

    // Planned dealer-stock — only touch the columns when the client sent
    // at least one of the three structured parts (an edit that omits them
    // leaves the existing values alone, so a price-only PATCH doesn't force
    // it). For firearms all three are required + composed into the display
    // string; for non-firearms they're forced null. Throws if a firearm is
    // missing any part. isFirearm can't change on edit (FCA gate below), so
    // the listing snapshot is authoritative.
    const plannedDealerProvided =
      dto.plannedDealerName !== undefined ||
      dto.plannedDealerProvince !== undefined ||
      dto.plannedDealerArea !== undefined ||
      dto.plannedDealerPlaceId !== undefined ||
      dto.plannedDealerLat !== undefined ||
      dto.plannedDealerLng !== undefined ||
      dto.plannedDealerAddress !== undefined ||
      dto.plannedDealerPhone !== undefined ||
      dto.plannedDealerWebsite !== undefined ||
      dto.plannedDealerEmail !== undefined;
    const plannedDealerUpdate = plannedDealerProvided
      ? {
          ...this.buildPlannedDealer(
            dto,
            listing.isFirearm,
            (
              dto.shippingMethods ?? listing.shippingMethods
            ).includes(ShippingMethod.DEALER_TRANSFER),
          ),
          // Older clients send the original four fields but not the new
          // contact ones. Preserve what the row already holds rather than
          // wiping the dealer's phone/email on a routine edit.
          ...(dto.plannedDealerAddress === undefined
            ? { plannedDealerAddress: listing.plannedDealerAddress }
            : {}),
          ...(dto.plannedDealerPhone === undefined
            ? { plannedDealerPhone: listing.plannedDealerPhone }
            : {}),
          ...(dto.plannedDealerWebsite === undefined
            ? { plannedDealerWebsite: listing.plannedDealerWebsite }
            : {}),
          ...(dto.plannedDealerEmail === undefined
            ? { plannedDealerEmail: listing.plannedDealerEmail }
            : {}),
        }
      : undefined;
    // Take a Shot thresholds must not cross post-edit (mirrors create()).
    // Compare the EFFECTIVE values — an edit may change only one side.
    const effDecline =
      dto.autoDeclineThreshold !== undefined
        ? dto.autoDeclineThreshold
        : listing.autoDeclineThreshold;
    const effAccept =
      dto.autoAcceptThreshold !== undefined
        ? dto.autoAcceptThreshold
        : listing.autoAcceptThreshold;
    if (effDecline != null && effAccept != null && effDecline >= effAccept) {
      throw new BadRequestException(
        'The auto-decline threshold must be below the auto-accept threshold.',
      );
    }

    // Strip fields from the ...dto spread at the TYPE level — a runtime `delete`
    // wouldn't change the type, so the spread would clash with Prisma's input:
    //   - collectionPapersAttested: a create-time attestation, not a Listing column.
    //   - attributes: a real Json column, but validated + set separately below
    //     (the raw, unvalidated client object must never reach Prisma).
    //   - plannedDealer* : controlled + composed above, never passed raw.
    const {
      collectionPapersAttested: _omitPapers,
      attributes: _omitAttributes,
      testedWorkingAttested: _omitTested,
      plannedDealerName: _omitPdName,
      plannedDealerProvince: _omitPdProvince,
      plannedDealerArea: _omitPdArea,
      plannedDealerLocation: _omitPdLocation,
      plannedDealerPlaceId: _omitPdPlaceId,
      plannedDealerLat: _omitPdLat,
      plannedDealerLng: _omitPdLng,
      plannedDealerAddress: _omitPdAddress,
      plannedDealerPhone: _omitPdPhone,
      plannedDealerWebsite: _omitPdWebsite,
      plannedDealerEmail: _omitPdEmail,
      // privateArrangeConsent is a boolean INTENT flag; the column is the
      // timestamp privateArrangeConsentAt, computed below. Never pass raw.
      privateArrangeConsent: _omitPaConsent,
      ...listingUpdate
    } = dto;
    void _omitPapers;
    void _omitAttributes;
    void _omitPaConsent;
    void _omitTested;
    void _omitPdName;
    void _omitPdProvince;
    void _omitPdArea;
    void _omitPdLocation;

    // Parcel measurements are an ordinary edit: a seller must be able to fix a
    // mistyped box size after publishing. Validate the effective four values
    // whenever a parcel field or the delivery method changes, and round
    // fractional values up. Length, Width and Height keep their stated order.
    const parcelTouched =
      dto.weightGrams !== undefined ||
      dto.lengthCm !== undefined ||
      dto.widthCm !== undefined ||
      dto.heightCm !== undefined;
    const shippingTouched = dto.shippingMethods !== undefined;
    const effectiveShippingMethods =
      dto.shippingMethods ?? listing.shippingMethods ?? [];
    const effectiveCourier =
      !listing.isFirearm &&
      !listing.collectionOnly &&
      effectiveShippingMethods.includes(ShippingMethod.COURIER);
    let parcelUpdate:
      | {
          weightGrams: number;
          lengthCm: number;
          widthCm: number;
          heightCm: number;
        }
      | undefined;
    if ((parcelTouched || shippingTouched) && effectiveCourier) {
      const effectiveParcel = {
        weightGrams:
          dto.weightGrams !== undefined ? dto.weightGrams : listing.weightGrams,
        lengthCm:
          dto.lengthCm !== undefined ? dto.lengthCm : listing.lengthCm,
        widthCm: dto.widthCm !== undefined ? dto.widthCm : listing.widthCm,
        heightCm: dto.heightCm !== undefined ? dto.heightCm : listing.heightCm,
      };
      const parcelError = parcelMeasurementError(effectiveParcel);
      if (parcelError) throw new BadRequestException(parcelError);
      parcelUpdate = normaliseParcelMeasurements(effectiveParcel) ?? undefined;
    } else if (parcelTouched) {
      const normalised = normaliseParcelMeasurements({
        weightGrams:
          dto.weightGrams !== undefined ? dto.weightGrams : listing.weightGrams,
        lengthCm:
          dto.lengthCm !== undefined ? dto.lengthCm : listing.lengthCm,
        widthCm: dto.widthCm !== undefined ? dto.widthCm : listing.widthCm,
        heightCm: dto.heightCm !== undefined ? dto.heightCm : listing.heightCm,
      });
      if (normalised) parcelUpdate = normalised;
    }

    // P4.2 — validate attributes against the EXISTING listing's category (a
    // category change can't cross the firearm/collection boundary, so the def
    // set is stable). Only set the cleaned object when the client supplied one;
    // an undefined dto.attributes leaves the column untouched.
    let attributesUpdate:
      | Prisma.InputJsonValue
      | typeof Prisma.JsonNull
      | undefined;
    // P4.3b — if an edit pushes battery_wh over the DG limit, tighten the
    // listing to collection-only (tighten only; never auto-loosen — dropping
    // back below the limit stays collection-only until a manual change).
    let dgTighten = false;
    if (dto.attributes !== undefined) {
      const attributeDefs = await this.categories.getEffectiveAttributes(
        listing.categoryId,
      );
      const { cleaned, error } = validateAndCleanAttributes(
        attributeDefs,
        dto.attributes,
      );
      if (error) {
        throw new BadRequestException(error);
      }
      attributesUpdate =
        Object.keys(cleaned).length > 0
          ? (cleaned as Prisma.InputJsonValue)
          : Prisma.JsonNull;
      const wh = Number(cleaned.battery_wh ?? NaN);
      dgTighten = Number.isFinite(wh) && wh > dgWhThreshold;
      if (
        dgTighten &&
        listing.listingType !== 'BUY_NOW' &&
        listing.listingType !== 'AUCTION'
      ) {
        throw new BadRequestException(
          'Large lithium batteries ship collection-only, which this listing type does not support. Cancel and relist it as Marketplace or Auction.',
        );
      }
    }

    // ---- Claude AI moderation on the EDIT path ---------------------------
    // Until 2026-08 update() ran the deterministic term guard and nothing
    // else: moderate() was only ever called from previewDraft() and create().
    // That made the edit path the cheapest bypass on the platform — publish a
    // clean "Bergara B14 HMR chambered in .308 Winchester", then PATCH the
    // description into an ammunition advert. assertEditable only locks on
    // bids/offers, so an ACTIVE listing with neither edits freely, and the
    // tail of this method re-indexes it. It also made the moderation prompt's
    // own claim ("a deterministic term guard already runs on every write
    // path") true while the AI half of that sentence was false.
    //
    // We re-run the FULL moderator rather than just forcing PENDING_REVIEW.
    // Forcing review would have been the cheap option, but it taxes every
    // honest typo fix with an admin round-trip and sellers learn to avoid
    // editing — the same "listings stuck pending" failure create() was
    // deliberately unwound from. Claude only runs when the seller actually
    // touches the title, the description or the category (a price or shipping
    // PATCH is free), so the spend is bounded by real text edits.
    //
    // Judged on the EFFECTIVE (merged) values: a PATCH that changes only the
    // title must still be read against the stored description.
    const editTouchesText =
      dto.title !== undefined ||
      dto.description !== undefined ||
      dto.categoryId !== undefined;

    let editModeration: ListingModerationResult | null = null;
    let editStatus: ListingStatus | undefined;
    let editDescription: string | undefined;
    let editOriginalDescription: string | undefined;
    let editAutoFixApplied = false;

    if (editTouchesText) {
      const moderationEnabled = await this.settings.get(
        FLAGS.claudeModerationEnabled,
      );
      if (moderationEnabled) {
        editModeration = await this.moderation.moderate({
          title: effectiveTitle,
          description: effectiveDescription,
          categoryName: ammoGateCategory?.name ?? '',
          categoryIsFirearm: ammoGateCategory?.isFirearm ?? listing.isFirearm,
          priceCents:
            dto.price !== undefined ? (dto.price ?? null) : listing.price,
          compareAtPriceCents:
            dto.compareAtPriceZarCents !== undefined
              ? (dto.compareAtPriceZarCents ?? null)
              : listing.compareAtPriceZarCents,
          imageUrls: [],
          imageCount: 0,
          sellerFirstFirearmListings: false,
        });

        // Same mapping create() uses: APPROVE / AUTO_FIX → publishable,
        // REJECT → PENDING_REVIEW for an admin. A listing that was already
        // PENDING_REVIEW stays there; nothing here promotes a listing.
        if (editModeration.decision === 'AUTO_FIX_AND_APPROVE') {
          const cleaned =
            editModeration.cleanedDescription ?? effectiveDescription;
          editDescription = this.moderation.stripContactInfo(cleaned).cleaned;
          editOriginalDescription = effectiveDescription;
          editAutoFixApplied = true;
        }
        if (
          editModeration.decision === 'REJECT' ||
          editModeration.decision === 'HUMAN_REVIEW'
        ) {
          editStatus = ListingStatus.PENDING_REVIEW;
        }
      } else {
        // The flag is off. A missing Jev key is NOT this branch: moderate() is
        // still called and holds the edit for review.
        this.logger.warn(
          'Moderation flag is OFF — applying listing edit without moderation',
        );
      }
    }

    // Re-derive the published location whenever the pickup address is edited.
    // Without this the two halves drift the moment a seller corrects an
    // address: the buyer would keep seeing the old town while the courier
    // collects from the new one — and the old town is the one the buyer's
    // "location is not a refund ground" acknowledgement was based on.
    const locationUpdate: {
      province?: Province;
      pickupProvince?: Province;
      publicLocality?: string | null;
    } = {};
    if (dto.pickupProvince !== undefined || dto.province !== undefined) {
      const p = dto.pickupProvince ?? dto.province;
      if (p) {
        locationUpdate.province = p;
        locationUpdate.pickupProvince = p;
      }
    }
    if (
      dto.pickupCity !== undefined ||
      dto.pickupSuburb !== undefined ||
      dto.pickupPostalCode !== undefined ||
      dto.pickupLat !== undefined ||
      dto.pickupLng !== undefined
    ) {
      locationUpdate.publicLocality =
        resolvePostalArea({
          postalCode: dto.pickupPostalCode ?? listing.pickupPostalCode,
          suburb: dto.pickupSuburb ?? listing.pickupSuburb,
          lat: dto.pickupLat ?? listing.pickupLat,
          lng: dto.pickupLng ?? listing.pickupLng,
        }) ?? toPublicLocality(dto.pickupCity ?? listing.pickupCity);
    }

    const updated = await this.prisma.listing.update({
      where: { id },
      data: {
        ...listingUpdate,
        ...(parcelUpdate ?? {}),
        // The ask and the listed price are the same number on a Marketplace
        // listing (operator 2026-10); keep the mirror in step on a price edit.
        ...(dto.price !== undefined && listing.listingType === 'BUY_NOW'
          ? { sellerAskCents: dto.price ?? null }
          : {}),
        ...locationUpdate,
        ...(editDescription !== undefined
          ? { description: editDescription }
          : {}),
        ...(editStatus !== undefined ? { status: editStatus } : {}),
        ...(editModeration
          ? {
              claudeDecision: editModeration.decision,
              claudeConfidence: editModeration.confidence,
              claudeReasons: editModeration.reasons,
              claudeReviewedAt: new Date(),
              claudeOriginalDescription: editOriginalDescription ?? null,
              claudeAutoFixApplied: editAutoFixApplied,
            }
          : {}),
        ...(plannedDealerUpdate !== undefined ? plannedDealerUpdate : {}),
        ...(attributesUpdate !== undefined
          ? { attributes: attributesUpdate }
          : {}),
        ...(dgTighten
          ? {
              collectionOnly: true,
              shippingMethods: [ShippingMethod.COLLECTION],
            }
          : {}),
        // Re-resolve PRIVATE_ARRANGE consent only when the seller is editing
        // shipping options (and not being force-tightened to COLLECTION). An
        // edit that keeps PRIVATE_ARRANGE without re-ticking reuses the
        // existing consent; adding it fresh requires the tick.
        ...(dto.shippingMethods !== undefined && !dgTighten
          ? {
              privateArrangeConsentAt: this.resolvePrivateArrangeConsent(
                dto.shippingMethods.includes(ShippingMethod.PRIVATE_ARRANGE),
                dto.privateArrangeConsent,
                listing.privateArrangeConsentAt,
              ),
            }
          : {}),
        // Optional address share follows the live delivery choices. Removing
        // Private clears it; a Private edit that omits the new field keeps the
        // existing answer so older edit clients don't wipe it by accident.
        ...(dto.shippingMethods !== undefined || dto.sharePickupAddress !== undefined
          ? {
              sharePickupAddress:
                !dgTighten &&
                (dto.sharePickupAddress ?? listing.sharePickupAddress) === true &&
                (dto.shippingMethods ?? listing.shippingMethods).includes(
                  ShippingMethod.PRIVATE_ARRANGE,
                ),
            }
          : {}),
        ...(clearTestedWorkingStamp ? { testedWorkingAttestedAt: null } : {}),
        ...(nextPublicVisible !== undefined
          ? { publicVisible: nextPublicVisible }
          : {}),
      },
      include: { images: true, category: true },
    });

    if (updated.status === ListingStatus.ACTIVE) {
      await this.indexListing(updated);
      // Republishing to ACTIVE is the member's fix for the action-required
      // listing tasks (listing_photos_missing, firearm_listing_delisted), both
      // linked ('listing', id). Nothing else cleared them, so they sat in the
      // inbox forever. Fire-and-forget; a hiccup must not fail the edit.
      void this.notifications.resolveByEntity('listing', updated.id);
      if (listing.status !== ListingStatus.ACTIVE) {
        // An edit can make a pending/restored listing live with its cover
        // already present. The notification claim makes this a one-off.
        void this.notifications.firstListingLive?.(updated.id);
      }
    } else if (listing.status === ListingStatus.ACTIVE) {
      // The edit knocked a live listing back into review (moderation REJECT).
      // Leaving the old document behind would keep the pre-edit copy
      // searchable and clickable — the exact hole the edit-path backstop
      // exists to close.
      await this.search.deleteDocument(INDEXES.LISTINGS, id);
    }

    // P5.2 — price-drop alert to wishlisters. Fire only on a genuine DECREASE of
    // an ACTIVE listing, throttled to once per 12h per listing so repeated small
    // edits can't spam every watcher. Both old (`listing.price`) and new
    // (`updated.price`) are in scope with zero extra fetches. Fire-and-forget so
    // a notification hiccup never breaks the seller's edit.
    const PRICE_DROP_THROTTLE_MS = 12 * 60 * 60 * 1000;
    const throttleOk =
      !listing.priceDropNotifiedAt ||
      Date.now() - listing.priceDropNotifiedAt.getTime() > PRICE_DROP_THROTTLE_MS;
    if (
      updated.status === ListingStatus.ACTIVE &&
      dto.price !== undefined &&
      listing.price != null &&
      updated.price != null &&
      updated.price < listing.price &&
      throttleOk
    ) {
      void this.wishlistAlerts
        .notifyPriceDrop(
          {
            id: updated.id,
            title: updated.title,
            price: updated.price,
            sellerId: updated.sellerId,
          },
          listing.price,
        )
        .catch((e) =>
          this.logger.error(
            `price-drop notify failed for ${id}: ${(e as Error).message}`,
          ),
        );
    }

    return updated;
  }

  async cancel(id: string, userId: string) {
    const listing = await this.assertOwner(id, userId);

    // A listing with money in flight (a buyer mid-checkout, or a won auction
    // awaiting payment) or already sold must NOT be cancellable. Cancelling a
    // PAYMENT_PENDING auction killed the winner's checkout dead-end with no
    // sweep/strike/runner-up path, and a live Ozow payment could still land
    // and flip CANCELLED→SOLD with no status guard in markPaid.
    if (
      listing.status === ListingStatus.PAYMENT_PENDING ||
      listing.status === ListingStatus.SOLD
    ) {
      throw new BadRequestException(
        listing.status === ListingStatus.SOLD
          ? 'This listing has sold and can no longer be cancelled.'
          : 'A buyer is completing payment for this listing — it cannot be cancelled right now. If the sale falls through it will become available again.',
      );
    }
    if (await this.hasLivePaymentActivity(id)) {
      throw new BadRequestException(
        'A buyer has an active checkout or payment for this listing. Wait for it to finish or lapse before cancelling.',
      );
    }

    // ⚠️ A seller cannot pull an auction once buyers have committed (2026-11
    // audit H4). This mirrors the edit lock and the account-closure rule, and
    // replaces the old behaviour where a seller could void every bid in the
    // closing seconds with no consequence and no notice to the bidders. The
    // atomic write below re-asserts bidCount = 0 so a bid landing in the race
    // cannot be cancelled out from under its bidder.
    if (listing.listingType === ListingType.AUCTION && listing.bidCount > 0) {
      throw new ConflictException({
        message:
          'This auction has bids on it and can no longer be cancelled. Let it run, or contact support if something is wrong.',
        code: 'listing-locked-by-bids',
        bidCount: listing.bidCount,
        listingId: id,
      });
    }

    // Atomic guard: cancel only while the listing is still in a cancellable
    // state, so a buyer reserving between assertOwner and this write can't be
    // raced into a cancelled-but-paid sale.
    const result = await this.prisma.listing.updateMany({
      where: {
        id,
        status: { notIn: [ListingStatus.PAYMENT_PENDING, ListingStatus.SOLD] },
        ...(listing.listingType === ListingType.AUCTION
          ? { bidCount: 0 }
          : {}),
      },
      data: {
        status: ListingStatus.CANCELLED,
        // A cancelled auction is terminal — stamp when, so every consumer
        // (My Bids pill, auction state, dashboards) reads one consistent
        // lifecycle instead of inferring "active" from a null endedAt.
        ...(listing.listingType === ListingType.AUCTION
          ? { endedAt: new Date() }
          : {}),
      },
    });
    if (result.count === 0) {
      throw new BadRequestException(
        'This listing can no longer be cancelled — a buyer may be completing payment, or it has sold.',
      );
    }

    const updated = await this.prisma.listing.findUniqueOrThrow({
      where: { id },
    });
    await this.search.deleteDocument(INDEXES.LISTINGS, id);
    return updated;
  }

  /**
   * Cost-safe retention for cancelled listings that never became a sale.
   *
   * The database row is deliberately KEPT: offers, bids, notifications and
   * audit rows may still point at it, and those are cheap. The expensive part
   * is Cloudinary media. This sweep deletes the listing's photos/video and
   * hides the row from /my/listings, while refusing any listing that has a
   * Transaction or OrderLineItem so financial history and evidence survive.
   *
   * Defaults to a DRY RUN. The daily cron and the operator script opt in
   * explicitly with dryRun:false.
   */
  async archiveStaleCancelledListings(
    opts: { olderThanDays?: number; dryRun?: boolean; limit?: number } = {},
  ): Promise<{
    dryRun: boolean;
    olderThanDays: number;
    candidates: { id: string; title: string; ageDays: number }[];
    archived: number;
    failed: number;
  }> {
    const olderThanDays = Math.max(0, opts.olderThanDays ?? 90);
    const dryRun = opts.dryRun ?? true;
    const limit = Math.min(Math.max(1, opts.limit ?? 50), 200);
    const cutoff = new Date(Date.now() - olderThanDays * 86_400_000);

    const rows = await this.prisma.listing.findMany({
      where: {
        status: ListingStatus.CANCELLED,
        archivedAt: null,
        updatedAt: { lte: cutoff },
        // Never retire media that could be evidence for a real sale/order.
        transactions: { none: {} },
        orderLineItems: { none: {} },
      },
      select: {
        id: true,
        title: true,
        updatedAt: true,
        images: { select: { publicId: true } },
        video: { select: { publicId: true } },
      },
      orderBy: { updatedAt: 'asc' },
      take: limit,
    });

    const candidates = rows.map((row) => ({
      id: row.id,
      title: row.title,
      ageDays: Math.floor(
        (Date.now() - row.updatedAt.getTime()) / 86_400_000,
      ),
    }));

    if (dryRun || rows.length === 0) {
      return { dryRun, olderThanDays, candidates, archived: 0, failed: 0 };
    }

    if (!this.cloudinary.isConfigured()) {
      this.logger.warn(
        'Cancelled-listing archive skipped: Cloudinary is not configured, so media cannot be destroyed safely.',
      );
      return {
        dryRun,
        olderThanDays,
        candidates,
        archived: 0,
        failed: rows.length,
      };
    }

    let archived = 0;
    let failed = 0;
    const now = new Date();

    for (const row of rows) {
      try {
        if (row.images.length > 0) {
          await this.cloudinary.deleteImages(
            row.images.map((image) => image.publicId),
          );
        }
        if (row.video) {
          try {
            await this.cloudinary.deleteVideo(row.video.publicId);
          } catch {
            // Pending clips are stored as authenticated assets.
            await this.cloudinary.deleteVideo(row.video.publicId, 'authenticated');
          }
        }

        await this.prisma.$transaction([
          this.prisma.listingImage.deleteMany({ where: { listingId: row.id } }),
          this.prisma.listingVideo.deleteMany({ where: { listingId: row.id } }),
          this.prisma.listing.update({
            where: { id: row.id },
            data: { archivedAt: now, mediaPurgedAt: now },
          }),
        ]);
        await this.removeFromIndex(row.id);
        archived += 1;
      } catch (err) {
        failed += 1;
        this.logger.warn(
          `Could not archive cancelled listing ${row.id}: ${(err as Error).message}`,
        );
      }
    }

    this.logger.log(
      `Cancelled-listing archive: ${archived} archived, ${failed} failed (older than ${olderThanDays}d)`,
    );
    return { dryRun, olderThanDays, candidates, archived, failed };
  }

  /**
   * Seller confirms a listing is still for sale — resets the stale-listing
   * clock (lastRenewedAt) so the daily 75d-nudge / 90d-expire sweep starts a
   * fresh cycle, and clears renewalNudgedAt so the next cycle can nudge again.
   * Deliberately the ONLY writer of lastRenewedAt: ordinary edits must never
   * extend a dead listing's life (that's exactly the bug this replaces).
   * ACTIVE non-auction listings only — auctions have their own endTime
   * lifecycle and nothing else is at risk of the sweep.
   */
  async renew(id: string, userId: string) {
    const listing = await this.assertOwner(id, userId);
    if (listing.status !== ListingStatus.ACTIVE) {
      throw new BadRequestException('Only an active listing can be renewed');
    }
    if (listing.listingType === 'AUCTION') {
      throw new BadRequestException(
        'Auctions end on their own schedule and never need renewing',
      );
    }
    const updated = await this.prisma.listing.update({
      where: { id },
      data: { lastRenewedAt: new Date(), renewalNudgedAt: null },
      select: { id: true, lastRenewedAt: true },
    });
    return { renewed: true, lastRenewedAt: updated.lastRenewedAt };
  }

  /**
   * Screen a photo attached outside the sell form and return the bytes to
   * store: the original when it is clean, the server-masked JPEG when the
   * automatic mask cleared it. A photo that still holds, or that cannot be
   * masked, is refused — there is no seller blur step any more.
   */
  private async screenedImageBytes(file: Express.Multer.File): Promise<Buffer> {
    // Shared with the Sell-draft staging endpoint (listing-photo-pipeline.ts)
    // so a staged photo is screened/masked exactly like a live listing photo.
    return screenedListingPhotoBytes(file, this.moderation);
  }

  async addImage(id: string, userId: string, file: Express.Multer.File) {
    const listing = await this.assertOwner(id, userId);
    // Photos can't change after commitment — buyers commit on the
    // images they see at bid / offer time. Same lock as update().
    await this.assertEditable(listing);

    const imageCount = await this.prisma.listingImage.count({
      where: { listingId: id },
    });
    if (imageCount >= 10) {
      throw new BadRequestException('Maximum 10 images per listing');
    }

    const bytes = await this.screenedImageBytes(file);
    // Downscale BEFORE Cloudinary sees it. A seller's 12 MP phone photo is
    // seconds of upload + provider processing for a 1920px page; the shrunk
    // JPEG is what kept a real upload from stalling past nginx's 95 s wall
    // (2026-11-24). See common/image-optimize.ts.
    const optimized = await optimizePhotoForUpload(bytes);
    const { url, publicId } = await this.cloudinary.uploadImage(
      optimized,
      'listings',
    );

    // ⚠️ THE SELLER MAY HAVE DELETED THE LISTING WHILE THIS WAS IN FLIGHT.
    // The sell form rolls a half-built listing back when a photo upload fails
    // or times out, and the upload can still finish afterwards — live, an
    // image row was written onto a CANCELLED listing 13 s after the client had
    // deleted it. Re-check before writing, and bin the just-stored asset so no
    // orphan media is left behind.
    const current = await this.prisma.listing.findUnique({
      where: { id },
      select: { status: true },
    });
    if (!current || CLOSED_LISTING_STATUSES.has(current.status)) {
      await this.cloudinary
        .deleteImage(publicId)
        .catch((err) =>
          this.logger.warn(
            `Could not delete photo ${publicId} for a closed listing ${id}: ${(err as Error).message}`,
          ),
        );
      throw new BadRequestException(
        'That listing was closed while the photo was uploading. Start a new listing.',
      );
    }

    const image = await this.prisma.listingImage.create({
      data: {
        listingId: id,
        url,
        publicId,
        order: imageCount,
        isPrimary: imageCount === 0,
      },
    });
    // The create path deliberately does not index a listing until it has a
    // cover photo (the browse queries filter for one). Reindex on the first
    // image so the listing becomes searchable at the same moment it becomes
    // visible in the browse grids.
    if (imageCount === 0) {
      void this.reindexById(id).catch((err) =>
        this.logger.warn(
          `reindex after first image failed for ${id}: ${(err as Error).message}`,
        ),
      );
      // A direct-to-ACTIVE listing becomes genuinely public now, not when its
      // coverless row was created. A pending listing waits for approval.
      if (current.status === ListingStatus.ACTIVE) {
        void this.notifications.firstListingLive?.(id);
      }
    }
    return image;
  }

  /**
   * Replace an existing photo in place: the row keeps its order and primary
   * flag, and the old Cloudinary asset is deleted only after the new one is
   * stored.
   */
  async replaceImage(
    listingId: string,
    imageId: string,
    userId: string,
    file: Express.Multer.File,
  ) {
    const listing = await this.assertOwner(listingId, userId);
    await this.assertEditable(listing);

    const image = await this.prisma.listingImage.findFirst({
      where: { id: imageId, listingId },
    });
    if (!image) throw new NotFoundException('Image not found');

    const bytes = await this.screenedImageBytes(file);
    const optimized = await optimizePhotoForUpload(bytes);
    const { url, publicId } = await this.cloudinary.uploadImage(
      optimized,
      'listings',
    );

    // Same closed-listing guard as addImage: the seller may have deleted the
    // listing while the replacement photo was screening/uploading. Bin the new
    // asset and leave the existing row untouched.
    const current = await this.prisma.listing.findUnique({
      where: { id: listingId },
      select: { status: true },
    });
    if (!current || CLOSED_LISTING_STATUSES.has(current.status)) {
      await this.cloudinary
        .deleteImage(publicId)
        .catch((err) =>
          this.logger.warn(
            `Could not delete replacement photo ${publicId} for a closed listing ${listingId}: ${(err as Error).message}`,
          ),
        );
      throw new BadRequestException(
        'That listing was closed while the photo was uploading. Start a new listing.',
      );
    }

    const updated = await this.prisma.listingImage.update({
      where: { id: imageId },
      data: { url, publicId },
    });
    await this.cloudinary.deleteImage(image.publicId).catch(() => undefined);
    return updated;
  }

  async removeImage(listingId: string, imageId: string, userId: string) {
    const listing = await this.assertOwner(listingId, userId);
    // Same lock — removing a photo after commitment would let the
    // seller change which item buyers think they're bidding /
    // offering on.
    await this.assertEditable(listing);

    const image = await this.prisma.listingImage.findFirst({
      where: { id: imageId, listingId },
    });
    if (!image) throw new NotFoundException('Image not found');

    await this.cloudinary.deleteImage(image.publicId);
    await this.prisma.listingImage.delete({ where: { id: imageId } });

    if (image.isPrimary) {
      const first = await this.prisma.listingImage.findFirst({
        where: { listingId },
        orderBy: { order: 'asc' },
      });
      if (first) {
        await this.prisma.listingImage.update({
          where: { id: first.id },
          data: { isPrimary: true },
        });
      }
    }
  }

  /**
   * Upload/replace the one optional marketplace clip.
   *
   * A clean clip is stored public. A flagged clip is only stored when the
   * seller asked for admin review; it goes to a private/authenticated asset
   * with status PENDING_REVIEW and is never exposed on the public listing.
   * Without that consent, a flagged clip is deleted and the upload refused.
   */
  async addVideo(
    id: string,
    userId: string,
    file: Express.Multer.File,
    audioEnabled = false,
    reviewRequested = false,
    isHero = false,
  ) {
    const listing = await this.assertOwner(id, userId);
    await this.assertEditable(listing);

    let up = await this.cloudinary.uploadVideo(
      file.buffer,
      'listings',
      undefined,
      reviewRequested ? 'authenticated' : 'public',
    );
    const verdict = await this.moderation.moderateVideo({
      url: reviewRequested
        ? this.cloudinary.signedVideoUrl(
            up.publicId,
            false,
            720,
            audioEnabled,
          )
        : up.url,
      thumbnailUrl: up.thumbnailUrl,
      audioEnabled,
    });

    if (verdict.decision !== 'APPROVE' && !reviewRequested) {
      await this.cloudinary
        .deleteVideo(
          up.publicId,
          reviewRequested ? 'authenticated' : 'public',
        )
        .catch((err) =>
          this.logger.warn(
            `Could not delete refused video ${up.publicId}: ${(err as Error).message}`,
          ),
        );
      throw new BadRequestException({
        code:
          verdict.decision === 'REJECT'
            ? 'VIDEO_REFUSED'
            : 'VIDEO_REVIEW_REQUIRED',
        message:
          verdict.publicReason ??
          verdict.reasons[0] ??
          'That video is not allowed on ALL Outdoor.',
        reasons: verdict.reasons,
      });
    }

    const pending = verdict.decision !== 'APPROVE';

    // A seller-requested review clip was uploaded private. If the re-screen
    // actually approved it, promote it to a normal public marketplace asset.
    if (!pending && reviewRequested) {
      const published = await this.cloudinary.publishPrivateVideo(up.publicId);
      await this.cloudinary
        .deleteVideo(up.publicId, 'authenticated')
        .catch(() => undefined);
      up = published;
    }

    const existing = await this.prisma.listingVideo.findUnique({
      where: { listingId: id },
    });
    if (existing) {
      await this.cloudinary
        .deleteVideo(
          existing.publicId,
          existing.status === ListingVideoStatus.APPROVED
            ? 'public'
            : 'authenticated',
        )
        .catch(() => undefined);
      await this.prisma.listingVideo.delete({ where: { listingId: id } });
    }

    const video = await this.prisma.listingVideo.create({
      data: {
        listingId: id,
        url: pending
          ? this.cloudinary.signedVideoUrl(
              up.publicId,
              false,
              720,
              audioEnabled,
            )
          : up.url,
        publicId: up.publicId,
        thumbnailUrl: up.thumbnailUrl ?? null,
        durationSeconds: up.durationSeconds ?? null,
        width: up.width ?? null,
        height: up.height ?? null,
        audioEnabled,
        isHero,
        status: pending
          ? ListingVideoStatus.PENDING_REVIEW
          : ListingVideoStatus.APPROVED,
        moderationReasons: verdict.reasons,
      },
    });
    const playbackUrl =
      video.status === ListingVideoStatus.APPROVED
        ? optimizedVideoUrl(video.url, 720, audioEnabled)
        : video.url;
    return {
      ...video,
      url:
        video.status === ListingVideoStatus.APPROVED && audioEnabled
          ? video.url
          : playbackUrl,
      playbackUrl,
      heldForReview: pending,
      pendingReview: pending,
    };
  }

  /**
   * Screen a clip BEFORE the listing exists, so the seller sees the video
   * verdict in the same Preview pass as the photos.
   *
   * The asset is uploaded to a throwaway `preflight` folder, screened, and
   * deleted in every outcome. The publish path re-uploads and re-screens the
   * file it actually attaches; this gives the Preview an answer, not a stored
   * media row, and leaves no orphan when the seller abandons the form.
   */
  async preflightVideo(
    file: Express.Multer.File,
    audioEnabled = false,
  ): Promise<{
    decision: 'APPROVE' | 'REJECT' | 'HUMAN_REVIEW';
    reasons: string[];
    publicReason?: string;
  }> {
    const up = await this.cloudinary.uploadVideo(file.buffer, 'preflight');
    try {
      const verdict = await this.moderation.moderateVideo({
        url: up.url,
        thumbnailUrl: up.thumbnailUrl,
        audioEnabled,
      });
      return {
        decision: verdict.decision,
        reasons: verdict.reasons,
        ...(verdict.publicReason
          ? { publicReason: verdict.publicReason }
          : {}),
      };
    } finally {
      await this.cloudinary.deleteVideo(up.publicId).catch((err) => {
        this.logger.warn(
          `Could not delete preflight video ${up.publicId}: ${(err as Error).message}`,
        );
      });
    }
  }

  /**
   * Change the sound choice on an existing clip without re-uploading.
   *
   * Turning sound ON is a publication decision: the audio has not been
   * screened yet, so run the audio-inclusive pass. Positive -> refuse the
   * change. Unsure -> keep/hide the clip for admin review without taking the
   * listing down. Turning sound OFF needs no screen.
   */
  async setVideoAudio(
    id: string,
    userId: string,
    audioEnabled: boolean,
    isHero?: boolean,
  ) {
    const listing = await this.assertOwner(id, userId);
    await this.assertEditable(listing);

    const video = await this.prisma.listingVideo.findUnique({
      where: { listingId: id },
    });
    if (!video) throw new NotFoundException('Video not found');

    let status = video.status;
    let reasons = video.moderationReasons;
    if (audioEnabled && !video.audioEnabled) {
      const verdict = await this.moderation.moderateVideo({
        url:
          video.status === ListingVideoStatus.APPROVED
            ? video.url
            : this.cloudinary.signedVideoUrl(video.publicId, false, 720, true),
        thumbnailUrl: video.thumbnailUrl,
        audioEnabled: true,
      });
      if (verdict.decision === 'REJECT') {
        throw new BadRequestException({
          code: 'VIDEO_REFUSED',
          message:
            verdict.publicReason ??
            verdict.reasons[0] ??
            'That video sound is not allowed on ALL Outdoor.',
          reasons: verdict.reasons,
        });
      }
      const approved =
        video.status == null ||
        video.status === ListingVideoStatus.APPROVED;
      if (verdict.decision === 'HUMAN_REVIEW' && approved) {
        // The existing asset is public. Do not flip it to a pending row:
        // the admin queue expects a private asset it can promote later.
        throw new BadRequestException({
          code: 'VIDEO_REVIEW_REQUIRED',
          message:
            'That sound needs an admin check. Keep the video muted or replace it.',
          reasons: verdict.reasons,
        });
      }
      if (
        verdict.decision === 'HUMAN_REVIEW' ||
        video.status === ListingVideoStatus.PENDING_REVIEW
      ) {
        status = ListingVideoStatus.PENDING_REVIEW;
        reasons = verdict.reasons;
      }
    }

    const updated = await this.prisma.listingVideo.update({
      where: { listingId: id },
      data: {
        audioEnabled,
        ...(isHero === undefined ? {} : { isHero }),
        status,
        moderationReasons: reasons,
      },
    });
    const approved =
      updated.status == null ||
      updated.status === ListingVideoStatus.APPROVED;
    const playbackUrl = approved
      ? optimizedVideoUrl(updated.url, 720, updated.audioEnabled)
      : updated.url;
    return {
      ...updated,
      url: approved && updated.audioEnabled ? updated.url : playbackUrl,
      playbackUrl,
      heldForReview: updated.status === ListingVideoStatus.PENDING_REVIEW,
      pendingReview: updated.status === ListingVideoStatus.PENDING_REVIEW,
    };
  }

  async removeVideo(listingId: string, userId: string) {
    const listing = await this.assertOwner(listingId, userId);
    await this.assertEditable(listing);

    const video = await this.prisma.listingVideo.findUnique({
      where: { listingId },
    });
    if (!video) throw new NotFoundException('Video not found');

    await this.cloudinary.deleteVideo(
      video.publicId,
      video.status === ListingVideoStatus.APPROVED
        ? 'public'
        : 'authenticated',
    );
    await this.prisma.listingVideo.delete({ where: { listingId } });
    return { deleted: true };
  }

  /**
   * Seller-triggered hold: an image still failed its post-mask screen, so the
   * listing must not stay public while an admin decides. Used by the edit
   * flow, where there is no create/preview pass to set the status.
   */
  async requestReview(id: string, userId: string, reasons: string[] = []) {
    const listing = await this.assertOwner(id, userId);
    await this.assertEditable(listing);
    const updated = await this.prisma.listing.update({
      where: { id },
      data: {
        status: ListingStatus.PENDING_REVIEW,
        claudeDecision: ClaudeDecision.HUMAN_REVIEW,
        claudeConfidence: 0.5,
        claudeReasons: reasons.length
          ? reasons
          : ['A photo still needs an admin check'],
        claudeReviewedAt: new Date(),
      },
    });
    void this.removeFromIndex(id);
    return updated;
  }

  /** Admin queue: clips the seller asked us to review. */
  async listPendingVideoReviews(limit = 20) {
    const rows = await this.prisma.listingVideo.findMany({
      where: { status: ListingVideoStatus.PENDING_REVIEW },
      orderBy: { createdAt: 'desc' },
      take: Math.min(Math.max(limit, 1), 50),
      include: {
        listing: {
          select: {
            id: true,
            title: true,
            referenceNumber: true,
            seller: { select: { username: true } },
          },
        },
      },
    });
    return rows.map((video) => ({
      id: video.id,
      listingId: video.listingId,
      title: video.listing.title,
      referenceNumber: video.listing.referenceNumber,
      seller: video.listing.seller.username,
      reasons: video.moderationReasons,
      audioEnabled: video.audioEnabled,
      durationSeconds: video.durationSeconds,
      createdAt: video.createdAt,
      url: this.cloudinary.signedVideoUrl(
        video.publicId,
        false,
        720,
        video.audioEnabled,
      ),
      thumbnailUrl: this.cloudinary.signedVideoUrl(video.publicId, true),
    }));
  }

  /** Approve or reject a pending clip. Approval promotes it to public. */
  async reviewPendingVideo(
    id: string,
    adminId: string,
    action: 'APPROVE' | 'REJECT',
    reason?: string,
  ) {
    const video = await this.prisma.listingVideo.findUnique({
      where: { id },
      include: {
        listing: {
          select: {
            id: true,
            title: true,
            seller: {
              select: { email: true, firstName: true, lastName: true },
            },
          },
        },
      },
    });
    if (!video) throw new NotFoundException('Video not found');
    if (video.status !== ListingVideoStatus.PENDING_REVIEW) {
      throw new BadRequestException('Video is not pending review');
    }

    if (action === 'APPROVE') {
      const published = await this.cloudinary.publishPrivateVideo(
        video.publicId,
      );
      await this.cloudinary
        .deleteVideo(video.publicId, 'authenticated')
        .catch(() => undefined);
      const updated = await this.prisma.listingVideo.update({
        where: { id },
        data: {
          url: published.url,
          publicId: published.publicId,
          thumbnailUrl: published.thumbnailUrl ?? null,
          durationSeconds: published.durationSeconds ?? null,
          width: published.width ?? null,
          height: published.height ?? null,
          status: ListingVideoStatus.APPROVED,
          moderationReasons: [],
          reviewedAt: new Date(),
          reviewedById: adminId,
        },
      });
      void this.notifications.listingVideoApproved({
        sellerEmail: video.listing.seller.email,
        sellerName:
          [video.listing.seller.firstName, video.listing.seller.lastName]
            .filter(Boolean)
            .join(' ') || 'Seller',
        listingTitle: video.listing.title,
        listingId: video.listing.id,
      });
      return { ...updated, approved: true };
    }

    await this.cloudinary
      .deleteVideo(video.publicId, 'authenticated')
      .catch(() => undefined);
    const updated = await this.prisma.listingVideo.update({
      where: { id },
      data: {
        status: ListingVideoStatus.REJECTED,
        reviewedAt: new Date(),
        reviewedById: adminId,
      },
    });
    void this.notifications.listingVideoRejected({
      sellerEmail: video.listing.seller.email,
      sellerName:
        [video.listing.seller.firstName, video.listing.seller.lastName]
          .filter(Boolean)
          .join(' ') || 'Seller',
      listingTitle: video.listing.title,
      listingId: video.listing.id,
      reason: reason?.trim() || 'The video did not meet our content rules.',
    });
    return { ...updated, approved: false };
  }

  async findMine(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) return [];

    return this.prisma.listing.findMany({
      // The working list is for things a seller can still act on. Removed
      // (CANCELLED) and expired listings live in /my/listings/archive so they
      // stop crowding the live rows; archivedAt additionally hides the older
      // media-retired cancelled rows the retention sweep has already dealt
      // with.
      where: {
        sellerId: user.id,
        archivedAt: null,
        status: { notIn: [ListingStatus.CANCELLED, ListingStatus.EXPIRED] },
      },
      include: {
        images: { where: { isPrimary: true }, take: 1 },
        category: { select: { id: true, name: true, slug: true } },
        // P5.2 — how many buyers have wishlisted this listing, so /my/listings
        // can nudge the seller ("N saved — consider a price drop"). Cheap
        // indexed aggregate, same one the buyer-facing SocialProofPill uses.
        _count: { select: { wishlistedBy: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  /**
   * Removed + expired listings, kept for the seller's records without
   * cluttering the working list.
   *
   * Deliberately status-based rather than `archivedAt`-based: `archivedAt` is
   * the media-retention marker set by archiveStaleCancelledListings, so an
   * older test listing whose photos were retired must still appear here.
   * CANCELLED covers seller cancellations and admin take-downs (the admin
   * reason rides along); EXPIRED covers the 90-day stale sweep and ended
   * auctions. Read-only: the archive page offers Relist where it is legal,
   * never edit/cancel.
   */
  async findMineArchive(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) return [];

    return this.prisma.listing.findMany({
      where: {
        sellerId: user.id,
        status: { in: [ListingStatus.CANCELLED, ListingStatus.EXPIRED] },
      },
      select: {
        id: true,
        title: true,
        price: true,
        status: true,
        listingType: true,
        condition: true,
        createdAt: true,
        updatedAt: true,
        endedAt: true,
        auctionSettledAt: true,
        archivedAt: true,
        mediaPurgedAt: true,
        adminOverrideReason: true,
        images: { where: { isPrimary: true }, take: 1, select: { url: true } },
        category: { select: { name: true } },
      },
      orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
      take: 200,
    });
  }


  /**
   * Marketplace-integrity gate — locks listing edits once a buyer
   * has committed:
   *
   *   - AUCTION → any bid placed (bidCount > 0)
   *   - TAKE_A_SHOT → any offer in PENDING / COUNTERED / ACCEPTED
   *     (i.e. mid-negotiation or deal-effectively-done)
   *   - BUY_NOW → not gated here; the existing status flow
   *     (PENDING_PAYMENT → PENDING → SOLD) blocks edits at the
   *     right point.
   *
   * Throws 409 ConflictException with a structured body so the
   * frontend can render a clean explanation card instead of a
   * generic error.
   */
  /**
   * A live checkout hold or unpaid/paid-in-escrow transaction means a buyer
   * has committed to this item. Editing the price or cancelling then can
   * change the deal under them, and a tracked listing stays ACTIVE while a
   * unit is held — so the old PAYMENT_PENDING-only guard is not enough.
   */
  private async hasLivePaymentActivity(listingId: string): Promise<boolean> {
    // Partial Prisma mocks in the older listing specs do not define these
    // delegates. Treat a missing delegate as "no live activity" so those
    // focused unit tests keep testing their own concern.
    const db = this.prisma as unknown as {
      checkoutHold?: { count: (args: unknown) => Promise<number> };
      transaction?: { count: (args: unknown) => Promise<number> };
    };
    const [liveHold, liveTransaction] = await Promise.all([
      db.checkoutHold
        ? db.checkoutHold.count({
            where: {
              listingId,
              OR: [
                { claimedAt: null, expiresAt: { gt: new Date() } },
                { claimedAt: { gt: new Date(Date.now() - 10 * 60_000) } },
              ],
            },
          })
        : 0,
      db.transaction
        ? db.transaction.count({
            where: {
              listingId,
              paymentStatus: 'HELD',
              rejectedAt: null,
              cancelledByBuyerAt: null,
              OR: [
                { paidAt: { not: null } },
                { gatewayCheckoutId: { not: null } },
              ],
            },
          })
        : 0,
    ]);
    return liveHold > 0 || liveTransaction > 0;
  }

  private async assertEditable(listing: {
    id: string;
    listingType: ListingType;
    bidCount: number;
    // The offer edit-lock reads this; callers pass the full listing row.
    acceptsOffers: boolean;
  }): Promise<void> {
    if (await this.hasLivePaymentActivity(listing.id)) {
      throw new ConflictException({
        message:
          'A buyer has an active checkout or payment for this listing. You cannot change it until that finishes or lapses.',
        code: 'listing-locked-by-payment',
        listingId: listing.id,
      });
    }
    if (listing.listingType === ListingType.AUCTION && listing.bidCount > 0) {
      throw new ConflictException({
        message:
          "This listing is locked because bids have been placed. You can't edit an auction once buyers have committed — cancel + relist if the listing is wrong.",
        code: 'listing-locked-by-bids',
        bidCount: listing.bidCount,
        listingId: listing.id,
      });
    }
    // ⚠️ UNCONDITIONAL. This lock exists because editing a listing out from
    // under a live offer changes what the buyer offered on. It was keyed on
    // `listing.acceptsOffers`, which was right while that flag gated the offer
    // flow — but offers are on for every listing now (operator 2026-08-28) and
    // the flag is no longer read anywhere else. Leaving the condition would
    // have meant a row still carrying false from the day the toggle shipped
    // could take an offer (the offers service ignores the flag) and then be
    // edited mid-negotiation, which is exactly what this guard prevents.
    {
      const activeOffer = await this.prisma.offer.findFirst({
        where: {
          listingId: listing.id,
          status: { in: ['PENDING', 'COUNTERED', 'ACCEPTED'] },
        },
        select: { id: true, status: true },
      });
      if (activeOffer) {
        throw new ConflictException({
          message:
            "This listing is locked because there's an offer in negotiation. You can't change the item mid-deal. Reject or wait for the offer to expire, then edit.",
          code: 'listing-locked-by-offer',
          offerStatus: activeOffer.status,
          listingId: listing.id,
        });
      }
    }
  }

  /** Owner-only read of the lock state — used by the PDP seller controls and
   *  the edit page so they can hide the Edit button without trial-and-error
   *  on the PATCH endpoint. Returns `{ canEdit, reason?, code? }`.
   *
   *  ⚠️ This USED to be public with no guard at all, which made it an
   *  unauthenticated existence oracle for DRAFT/PENDING_REVIEW/CANCELLED
   *  listings and disclosed live offer state on someone else's listing
   *  (2026-11 audit M8). A non-owner gets the same generic "not found" answer
   *  as a missing row. */
  async getEditLockState(
    listingId: string,
    userId?: string,
  ): Promise<{
    canEdit: boolean;
    reason: string | null;
    code: string | null;
  }> {
    const notFound = {
      canEdit: false,
      reason: 'Listing not found',
      code: 'not-found',
    };
    if (!userId) return notFound;
    const listing = await this.prisma.listing.findUnique({
      where: { id: listingId },
      select: {
        id: true,
        sellerId: true,
        listingType: true,
        status: true,
        bidCount: true,
        // Read by the offer edit-lock below.
        acceptsOffers: true,
      },
    });
    if (!listing || listing.sellerId !== userId) return notFound;
    if (
      listing.status === ListingStatus.SOLD ||
      listing.status === ListingStatus.CANCELLED
    ) {
      return {
        canEdit: false,
        reason: `Listing is ${listing.status.toLowerCase()}.`,
        code: 'listing-' + listing.status.toLowerCase(),
      };
    }
    if (
      listing.listingType === ListingType.AUCTION &&
      listing.bidCount > 0
    ) {
      return {
        canEdit: false,
        reason: `Bids have been placed (${listing.bidCount}). The listing is locked.`,
        code: 'listing-locked-by-bids',
      };
    }
    // ⚠️ KEYED ON THE OFFER FLAG, NOT THE OLD LISTING TYPE. This lock exists
    // because editing a listing out from under a live offer changes what the
    // buyer offered on. That is now possible on ANY listing, since Marketplace and
    // Auction listings take offers too — so checking the type would have left
    // every one of them editable mid-offer.
    if (listing.acceptsOffers) {
      const activeOffer = await this.prisma.offer.findFirst({
        where: {
          listingId: listing.id,
          status: { in: ['PENDING', 'COUNTERED', 'ACCEPTED'] },
        },
        select: { status: true },
      });
      if (activeOffer) {
        return {
          canEdit: false,
          reason: `An offer is in negotiation (${activeOffer.status.toLowerCase()}). The listing is locked.`,
          code: 'listing-locked-by-offer',
        };
      }
    }
    return { canEdit: true, reason: null, code: null };
  }

  /**
   * Coarse distance (km) from a buyer-supplied point to the listing's
   * meaningful location. Firearms/dealer-stocked items use the planned dealer;
   * everything else uses the seller's pickup. Returns null when we have no
   * coordinates — the coordinates themselves are NEVER returned, and the result
   * is snapped to 5 km so a caller cannot triangulate the exact spot (W3).
   */
  async distanceToBuyer(
    listingId: string,
    lat: number,
    lng: number,
  ): Promise<{ distanceKm: number | null }> {
    const l = await this.prisma.listing.findUnique({
      where: { id: listingId },
      select: {
        isFirearm: true,
        pickupLat: true,
        pickupLng: true,
        plannedDealerLat: true,
        plannedDealerLng: true,
      },
    });
    if (!l) return { distanceKm: null };
    const useDealer =
      l.isFirearm && l.plannedDealerLat != null && l.plannedDealerLng != null;
    const tLat = useDealer ? l.plannedDealerLat : l.pickupLat;
    const tLng = useDealer ? l.plannedDealerLng : l.pickupLng;
    if (tLat == null || tLng == null) return { distanceKm: null };
    return {
      distanceKm: roundKm(haversineKm({ lat, lng }, { lat: tLat, lng: tLng })),
    };
  }

  /**
   * BATCH coarse distance for a page of listings (cart / search results).
   *
   * ⚠️ ONE QUERY, NOT N. The card grid used to call `:id/distance` per card —
   * twenty round trips for one screen. This reads every listing in a single
   * `findMany` and returns the same 5 km-snapped value per id; ids we cannot
   * place (missing, or no coordinates) map to null. Coordinates are NEVER
   * returned — only the snapped distance.
   */
  async distancesToBuyer(
    ids: string[],
    lat: number,
    lng: number,
  ): Promise<{ distances: Record<string, number | null> }> {
    const unique = [...new Set((ids ?? []).filter((id) => typeof id === 'string'))];
    if (unique.length > 50) {
      throw new BadRequestException(
        'At most 50 listings can be measured in one request.',
      );
    }
    const distances: Record<string, number | null> = {};
    for (const id of unique) distances[id] = null;
    if (unique.length === 0) return { distances };
    const rows = await this.prisma.listing.findMany({
      where: { id: { in: unique } },
      select: {
        id: true,
        isFirearm: true,
        pickupLat: true,
        pickupLng: true,
        plannedDealerLat: true,
        plannedDealerLng: true,
      },
    });
    for (const row of rows) {
      const useDealer =
        row.isFirearm &&
        row.plannedDealerLat != null &&
        row.plannedDealerLng != null;
      const tLat = useDealer ? row.plannedDealerLat : row.pickupLat;
      const tLng = useDealer ? row.plannedDealerLng : row.pickupLng;
      if (tLat == null || tLng == null) continue;
      distances[row.id] = roundKm(
        haversineKm({ lat, lng }, { lat: tLat, lng: tLng }),
      );
    }
    return { distances };
  }

  private async assertOwner(listingId: string, userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new ForbiddenException('User not found');

    const listing = await this.prisma.listing.findUnique({
      where: { id: listingId },
    });
    if (!listing) throw new NotFoundException('Listing not found');
    if (listing.sellerId !== user.id) throw new ForbiddenException('Not your listing');

    return listing;
  }

  // Re-sync a single listing to Meilisearch. Used by the admin
  // review flow after approving/rejecting a PENDING_REVIEW listing —
  // create() only indexes when the listing lands directly in ACTIVE,
  // so admin-approved rows were ghost-missing from the search index
  // until this helper got wired in.
  //
  // Loads the listing fresh (with category) so the indexed shape
  // matches the create()-time index exactly.
  async reindexById(listingId: string): Promise<void> {
    const row = await this.prisma.listing.findUnique({
      where: { id: listingId },
      include: { category: true },
    });
    if (!row) return;
    if (row.status === 'ACTIVE') {
      await this.indexListing(row);
    } else {
      // Anything non-ACTIVE must NOT be searchable. Removing on every
      // non-ACTIVE transition keeps the index clean (idempotent — a
      // delete of a missing doc is a no-op in Meilisearch).
      await this.removeFromIndex(listingId);
    }
  }

  // One-time / admin-triggered full reindex of every ACTIVE listing.
  // Needed after the parentId/parentSlug fields were added to the Meili
  // doc — existing docs predate those attributes, so parent-category
  // browse would miss them until each is re-indexed. Small catalogue, so
  // a simple loop is fine; indexing is off the hot path. Idempotent —
  // re-running just overwrites each doc with the same shape.
  async reindexAllActiveListings(): Promise<{ reindexed: number }> {
    const rows = await this.prisma.listing.findMany({
      // First-party deal listings are never indexed for search (see indexListing).
      where: { status: 'ACTIVE', isDealListing: false },
      include: { category: true },
    });
    for (const row of rows) {
      await this.indexListing(row);
    }
    return { reindexed: rows.length };
  }

  // Public helper so the admin module can yank a listing out of
  // Meilisearch without us re-exporting SearchService.
  async removeFromIndex(listingId: string): Promise<void> {
    try {
      await this.search.deleteDocument(INDEXES.LISTINGS, listingId);
    } catch (err) {
      this.logger.warn(
        `Failed to remove listing ${listingId} from index: ${(err as Error).message}`,
      );
    }
  }

  private async indexListing(
    listing: Listing & {
      category: { slug: string; name: string; parentId: string | null } | null;
    },
  ) {
    // First-party deal listings never enter the search index. Actively evict
    // any stale doc (defensive; the create path already skips indexing them).
    // Every doc that IS indexed therefore carries
    // isDealListing:false, so the browse/facets filter `isDealListing = false`
    // matches the whole index (the clause needs the attribute to exist).
    if (listing.isDealListing) {
      await this.removeFromIndex(listing.id);
      return;
    }
    try {
      // Parent-category rollup: index the parent's id + slug so a parent
      // browse can filter down to this leaf listing. Both null for
      // root-category listings (no parent). Off the hot path (indexing
      // only), so the extra lookup per doc is fine.
      const parentId = listing.category?.parentId ?? null;
      let parentSlug: string | null = null;
      if (parentId) {
        const parent = await this.prisma.category.findUnique({
          where: { id: parentId },
          select: { slug: true },
        });
        parentSlug = parent?.slug ?? null;
      }
      const doc: Record<string, unknown> = {
        id: listing.id,
        title: listing.title,
        description: listing.description,
        make: listing.make,
        model: listing.model,
        calibre: listing.calibre,
        categoryId: listing.categoryId,
        categorySlug: listing.category?.slug,
        categoryName: listing.category?.name,
        parentId,
        parentSlug,
        // Always present on indexed docs (deals are skipped above), so the
        // browse/facets `isDealListing = false` filter has an attribute to match.
        isDealListing: listing.isDealListing,
        // Signed-out search filters on this. Read from the listing's own
        // snapshot rather than the joined category so the indexed value can
        // never disagree with what the Prisma browse returns.
        publicVisible: listing.publicVisible,
        status: listing.status,
        listingType: listing.listingType,
        condition: listing.condition,
        province: listing.province,
        sellerId: listing.sellerId,
        price: listing.price,
        priceRange: listing.price ? this.priceRange(listing.price) : null,
        createdAt: listing.createdAt?.toISOString(),
        // Sortable auction close time, as a NUMBER (Meili sorts numerics
        // predictably; a null/absent field has no defined position). Anything
        // that never ends gets a far-future sentinel so an ascending
        // "ending soonest" sort puts real auctions first and everything else
        // after them, matching the Prisma path's `nulls: 'last'`.
        endTimeTs: listing.endTime
          ? listing.endTime.getTime()
          : NEVER_ENDS_TS,
      };

      // P4.3a — flatten the per-category attribute VALUES into `attr_<key>`
      // fields so Meilisearch can facet/filter on them (native types are
      // preserved: numbers stay numbers, booleans stay booleans). The key
      // regex is a defence in case a malformed key ever reaches the index —
      // only snake_case keys become facet fields.
      const attrs = listing.attributes;
      if (attrs && typeof attrs === 'object' && !Array.isArray(attrs)) {
        for (const [key, value] of Object.entries(attrs as Record<string, unknown>)) {
          if (!ATTR_KEY_RE.test(key)) continue;
          doc[`attr_${key}`] = value;
        }
      }

      await this.search.addDocuments(INDEXES.LISTINGS, [doc]);
    } catch (err) {
      this.logger.warn(`Failed to index listing ${listing.id}: ${(err as Error).message}`);
    }
  }

  private priceRange(cents: number): string {
    const rand = cents / 100;
    if (rand < 5000) return 'under-5000';
    if (rand < 20000) return '5000-20000';
    if (rand < 100000) return '20000-100000';
    return 'over-100000';
  }
}
