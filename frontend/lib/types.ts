export type ListingType = 'BUY_NOW' | 'TAKE_A_SHOT' | 'AUCTION';
export type ListingStatus = 'DRAFT' | 'PENDING_REVIEW' | 'ACTIVE' | 'PAYMENT_PENDING' | 'SOLD' | 'CANCELLED' | 'EXPIRED';
export type Condition = 'NEW' | 'LIKE_NEW' | 'GOOD' | 'FAIR' | 'POOR';
/**
 * The public seller ladder: New → Established → Trusted → Top Seller.
 *
 * ⚠️ `DEALER` IS LEGACY AND MUST STAY HARMLESS. No code awards it any more and
 * no copy describes it — an old row may still carry the value, so the label
 * maps keep a plain "Dealer" entry rather than rendering a raw enum. Tiers are a
 * display of a seller's record only; they do not affect ranking or visibility.
 */
export type SellerTier = 'NEW' | 'ESTABLISHED' | 'TRUSTED' | 'TOP_SELLER' | 'DEALER';
// Subscription tier — orthogonal to SellerTier. Drives the GG+ pill
// (MEMBER/PRO) rendered next to usernames site-wide per Phase E1
// (OD1 locked). FREE users don't get a pill.
export type SubscriptionTier = 'FREE' | 'MEMBER' | 'PRO';
export type Province =
  | 'EASTERN_CAPE'
  | 'FREE_STATE'
  | 'GAUTENG'
  | 'KWAZULU_NATAL'
  | 'LIMPOPO'
  | 'MPUMALANGA'
  | 'NORTH_WEST'
  | 'NORTHERN_CAPE'
  | 'WESTERN_CAPE';

export interface ListingImage {
  id: string;
  url: string;
  publicId: string;
  order: number;
  isPrimary: boolean;
}

/** One optional marketplace clip on a listing. `playbackUrl` is the
 * compressed-but-complete derivative the gallery should play. When
 * `audioEnabled` is false the delivered file has no audio track. */
export interface ListingVideo {
  id: string;
  url: string;
  publicId?: string;
  thumbnailUrl: string | null;
  durationSeconds: number | null;
  width: number | null;
  height: number | null;
  audioEnabled?: boolean;
  /** Seller opted in to showing the clip as the listing cover. */
  isHero?: boolean;
  playbackUrl?: string | null;
  /** Owner-only when not APPROVED; public listings only receive APPROVED. */
  status?: 'APPROVED' | 'PENDING_REVIEW' | 'REJECTED';
}

// Per-category attribute definition (P4.1/P4.2). Returned by
// GET /categories/:id/attributes — the category's own attributes plus
// any inherited from its ancestors, already sorted leaf-first then by
// sortOrder. Drives the dynamic "Specifications" fields on the Sell
// form and the spec table on listing detail.
export interface CategoryAttributeDef {
  id: string;
  categoryId: string;
  // The key values are stored under on Listing.attributes.
  key: string;
  label: string;
  type: 'NUMBER' | 'SELECT' | 'TEXT' | 'BOOLEAN';
  unit: string | null;
  options: string[];
  required: boolean;
  filterable: boolean;
  sortOrder: number;
  isActive: boolean;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  isFirearm: boolean;
  // Collection-only categories (e.g. trailers / caravans) — items are
  // collected in person from the seller, never couriered. Forces
  // shippingMethods = ['COLLECTION'] on the listing.
  collectionOnly?: boolean;
  // Requires a papers attestation at listing + checkout (e.g. trailers /
  // caravans need NaTIS registration + roadworthy handed over at
  // collection). Checkbox-only — no documents are collected.
  requiresPapers?: boolean;
  // P5.4 — electronics/appliance categories that show the optional
  // "tested & working" seller-attestation checkbox on the sell form.
  showTestedWorkingAttestation?: boolean;
  // Subset of isFirearm — categories that MUST ship via licensed-dealer
  // transfer (Firearms + Barrels under Gun Smithing).
  requiresLicence: boolean;
  // Whether this category appears on the used marketplace Sell form +
  // filters. False for live-ammo categories.
  availableSecondhand: boolean;
  // Whether this category appears on the dealer New Store (M3 phase).
  availableNewStore: boolean;
  parentId: string | null;
  sortOrder: number;
}

// Returned by GET /categories/with-counts — the active taxonomy plus a
// rolled-up active-listing count per category (a parent's count already
// includes its children). Only the fields the discovery surfaces need are
// typed here; the endpoint is a lean projection, not the full Category row.
export interface CategoryWithCount {
  id: string;
  name: string;
  slug: string;
  parentId: string | null;
  isActive: boolean;
  sortOrder: number;
  count: number;
}

export interface ListingSeller {
  id: string;
  userId: string;
  // Public-facing handle. ALL Outdoor platform policy: we DON'T
  // display real names anywhere on public listings. Use this in
  // listing-detail / card / Q&A / seller-profile views. firstName/
  // lastName are kept on the payload for internal flows (order
  // confirmation chips, KYC banner) but should not surface on
  // public pages.
  username: string | null;
  firstName: string | null;
  lastName: string | null;
  avatarUrl: string | null;
  sellerTier: SellerTier;
  totalSales: number;
  createdAt: string;
  // Phase E1 — subscription-tier badges rendered next to username site-wide.
  // OD1 locked: subscriptionTier MEMBER/PRO → GG+ pill.
  // OD2 locked: isVerifiedExpert → verified-expert badge.
  // Browse cards omit expertBadgeReason (smaller payload); listing-
  // detail + seller profile include it so the badge tooltip can
  // show the public rationale the admin entered.
  subscriptionTier?: SubscriptionTier;
  isVerifiedExpert?: boolean;
  expertBadgeReason?: string | null;
  // Detail-only trust signals for the seller verification ring. Booleans
  // only — never the underlying KYC / email / phone rows. Present on listing
  // detail responses; absent from browse. "Fully verified" = all three true.
  verification?: {
    phoneVerified: boolean;
    emailVerified: boolean;
    idVerified: boolean;
  };
  // UX-1b — seller-level rating shown on cards + near the PDP title.
  // averageRating is a cached denormalised field (null until the seller
  // has any rating); _count.ratingsReceived is the review count. Both are
  // populated by the browse + listing-detail selections.
  averageRating?: number | null;
  _count?: { ratingsReceived?: number };
}

// Public seller profile (GET /sellers/:userId). Superset of the
// inline ListingSeller — adds avgRating + verifiedExpertAt for the
// profile page header. Powers the /sellers/[userId] surface so
// the badge tooltip can show when the badge was granted.
export interface PublicSellerProfile {
  id: string;
  userId: string;
  username: string | null;
  avatarUrl: string | null;
  sellerTier: SellerTier;
  totalSales: number;
  averageRating: number | null;
  /**
   * The seller's review count across every rating they have received.
   *
   * ⚠️ THE STOREFRONT MUST RENDER THIS, NOT `ratings.length`. The reviews
   * endpoint is capped (50 most recent), so the array's length is a page size,
   * not a review count — the stars and "N reviews" line come from the cached
   * card-consistent fields here.
   */
  totalRatings: number;
  createdAt: string;
  subscriptionTier: SubscriptionTier;
  isVerifiedExpert: boolean;
  verifiedExpertAt: string | null;
  expertBadgeReason: string | null;
  // Identity (KYC) verified — boolean trust tick, no PII.
  idVerified?: boolean;
  verification?: {
    phoneVerified: boolean;
    emailVerified: boolean;
    idVerified: boolean;
  };
}

/**
 * One public review on a seller's storefront.
 *
 * ⚠️ NO INTERNAL IDS ON THE PUBLIC RESPONSE. `GET /ratings/seller/:id` returns at
 * most the 50 most recent reviews without internal ids; the storefront uses the
 * array only to render, so `id` is optional and the list keys on a review's
 * stable content instead.
 */
export interface SellerRating {
  id?: string;
  stars: number;
  comment: string | null;
  sellerResponse: string | null;
  createdAt: string;
  // Public-facing reviews — username only per platform policy.
  rater: {
    username: string | null;
    verification?: {
      phoneVerified: boolean;
      emailVerified: boolean;
      idVerified: boolean;
    };
  };
  transaction: { listing: { title: string } };
}

export interface Address {
  id: string;
  label: string | null;
  building: string | null;
  street: string;
  address2: string | null;
  suburb: string | null;
  city: string;
  postalCode: string;
  province: Province;
  lat: number | null;
  lng: number | null;
  isDefault: boolean;
}

export interface Me {
  id: string;
  email: string;
  username: string | null;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  phoneVerified: boolean;
  /** Set at sign-up; login refuses an unverified address. */
  emailVerifiedAt?: string | null;
  avatarUrl: string | null;
  sellerTier: SellerTier;
  kycStatus: 'NONE' | 'PENDING' | 'VERIFIED' | 'REJECTED' | 'UNDER_REVIEW';
  kycVerifiedAt: string | null;
  // Set by the backend when the seller's first sale triggers verification.
  // The in-app KYC banner reads this to decide whether to surface.
  kycRequiredAt: string | null;
  // Computed server-side. Before a paid sale a member is a buyer: verified
  // contact details are enough (no address/banking requirement). After the
  // first paid sale: five sections at 20% each, adding address, banking and
  // the two identity-verification stages. Render
  // defensively — skip unknown keys so old clients never crash when the
  // backend grows the union.
  profileCompleteness: {
    percent: number; // 0–100
    missing: (
      | 'name'
      | 'phone'
      | 'address'
      | 'banking'
      | 'identity'
      | 'verification'
    )[];
    // 'seller' = the 5×20% shape (drives the verification progress bar);
    // may be absent on older backend deploys — treat missing as 'buyer'.
    shape?: 'buyer' | 'seller';
  };
  trustScore: number;
  averageRating: number | null;
  totalSales: number;
  createdAt: string;
  // Personal / shipping address — distinct from per-listing pickup.
  addrBuilding: string | null;
  addrStreet: string | null;
  addrAddress2: string | null;
  addrSuburb: string | null;
  addrCity: string | null;
  addrPostalCode: string | null;
  addrProvince: Province | null;
  addrLat: number | null;
  addrLng: number | null;
  // Address book (Phase 2) — multiple saved delivery addresses. The
  // legacy single address above stays as the fallback default.
  savedAddresses?: Address[];
  // Per-channel notification mute (Phase 2). Default true.
  notifyEmailEnabled?: boolean;
  notifySmsEnabled?: boolean;
  // Silences the Take a Shot offer notification ONLY (Default true). The
  // offer itself is still written and still appears in the seller's lists.
  notifyOffersEnabled?: boolean;
  // Seller default parcel size (Phase 6 P6.3) — pre-fills the sell form.
  defaultWeightGrams?: number | null;
  defaultLengthCm?: number | null;
  defaultWidthCm?: number | null;
  defaultHeightCm?: number | null;
  // Stamped when the seller's payout details (name, verified phone, address
  // and banking) are all on file — including via the normal profile edits.
  // Payout flow is gated on this being non-null.
  profileCompletedAt: string | null;
  // Banking — collected only when the member needs it (a payout, or a buyer refund). Account
  // number is returned masked client-side (we don't show the raw
  // value back); the other fields show in /profile/edit so the
  // seller can confirm what we have on file.
  bankVerifiedAt: string | null;
  bankName: string | null;
  bankAccountHolder: string | null;
  bankAccountNumber: string | null;
  bankBranchCode: string | null;
  bankAccountType: string | null;
  /** `PASS:`/`MISMATCH:`/`FAILED:`/`REQUESTED:` — the last BANV outcome. */
  bankAvsResult?: string | null;
  // A bank change waiting on BANV. On the Peach rail these are NOT the payout
  // destination: the live bank* fields above stay in force until the verdict
  // passes, and a mismatch drops this set without touching them.
  pendingBankName?: string | null;
  pendingBankAccountHolder?: string | null;
  pendingBankAccountNumber?: string | null;
  pendingBankBranchCode?: string | null;
  pendingBankAccountType?: string | null;
  pendingBankRequestedAt?: string | null;
  // Legacy stamp from the removed post-sign-up channel-preferences sheet.
  // Kept on the API shape for older rows; no current surface reads it.
  channelPrefsPromptedAt?: string | null;
}

export interface Listing {
  id: string;
  // Human-trackable code shown to sellers + buyers. Prefix encodes
  // listingType: UM = BUY_NOW, AU = AUCTION, TS = TAKE_A_SHOT.
  // Nullable for legacy rows that haven't been back-filled.
  referenceNumber: string | null;
  title: string;
  description: string;
  price: number | null; // ZAR cents; null for TAKE_A_SHOT
  // UX-7 — optional compare-at / "was" price (ZAR cents). Display-only discount
  // signal (strikethrough + "% off"); BUY_NOW only, > price, ≤ 4× price.
  compareAtPriceZarCents?: number | null;
  listingType: ListingType;
  // Shipping methods the seller offered in the Sell form. [COURIER]
  // for non-firearms or [DEALER_TRANSFER, PRIVATE_ARRANGE] for
  // firearms. Empty array means "any legal option" (legacy).
  // Firearm listings ALWAYS include DEALER_TRANSFER (mandatory per
  // platform policy 2026-05-26 + SAPS regs); PRIVATE_ARRANGE is the
  // optional additional offer the seller can include.
  shippingMethods: ShippingMethod[];
  // Packed parcel weight and outer-box dimensions used for courier quotes.
  // Null on firearms/collection-only rows and legacy listings that predate
  // the sell-form measurement fields.
  weightGrams?: number | null;
  lengthCm?: number | null;
  widthCm?: number | null;
  heightCm?: number | null;
  // Optional consent to include the full pickup address with the normal
  // PRIVATE_ARRANGE contact reveal. Only populated on the private order
  // detail response after payment + acceptance; never on public listings.
  sharePickupAddress?: boolean;
  pickupBuilding?: string | null;
  pickupStreet?: string | null;
  pickupAddress2?: string | null;
  pickupSuburb?: string | null;
  pickupCity?: string | null;
  pickupPostalCode?: string | null;
  // The SELLER-nominated stocking dealer (e.g. "Pretoria Arms, Centurion"),
  // shown to buyers on listing detail. Required only when the listing offers
  // DEALER_TRANSFER; null for private-only firearms and non-firearms.
  plannedDealerLocation: string | null;
  // Structured planned dealer-stock parts (mandatory for firearms since
  // 2026-07-13). plannedDealerLocation above is the composed display string.
  plannedDealerName: string | null;
  plannedDealerProvince: string | null;
  plannedDealerArea: string | null;
  plannedDealerPlaceId?: string | null;
  plannedDealerLat?: number | null;
  plannedDealerLng?: number | null;
  // Dealer contact, owner-only. Phone/email/website are for verification and
  // the dealer portal; never rendered on the public listing.
  plannedDealerPhone?: string | null;
  plannedDealerWebsite?: string | null;
  plannedDealerEmail?: string | null;
  plannedDealerAddress?: string | null;
  status: ListingStatus;
  condition: Condition;
  province: Province;
  // PUBLIC vicinity — town/city only, never a street, unit or suburb. This is
  // what a buyer must see before paying, and it is the factual basis for
  // "location is not a refund ground". Null on a listing created before the
  // column existed; render the province alone in that case.
  publicLocality?: string | null;
  isFirearm: boolean;
  // The licence expiry read from the seller's licence photo, shown on the
  // detail page below the description so a buyer can see the licence
  // validity before paying. Null for non-firearms or when unreadable.
  // The holder name and licence photos stay private.
  licenceExpiresAt?: string | null;
  // False for a members-only (regulated / weapon-adjacent) listing. The API
  // 404s these for anonymous callers, so a listing carrying `false` here has
  // by definition been served to a signed-in member — the flag exists so the
  // page can suppress SEO output (Product JSON-LD, indexable metadata) that
  // would be meaningless or harmful for stock the public cannot see.
  publicVisible?: boolean;
  // Collection-only — this item is collected in person from the seller
  // (no courier). Mirrors the category flag; forces shippingMethods to
  // ['COLLECTION']. Payment is held until the buyer confirms collection.
  collectionOnly?: boolean;
  // Requires a papers attestation (trailers / caravans). Seller attests
  // they hold valid registration + roadworthy at listing time; the buyer
  // acknowledges at checkout. Checkbox-only — no documents are collected.
  requiresPapers?: boolean;
  // P5.4 — set (ISO string) when the seller made the optional "tested &
  // working" claim at listing. The SELLER'S own statement (CPA s41), shown as
  // a "Seller attests: tested & working" badge on the detail page.
  testedWorkingAttestedAt?: string | null;
  // Inventory / quantity (Phase 8a). trackInventory=false for single items.
  trackInventory?: boolean;
  quantityAvailable?: number;
  quantityReserved?: number;
  make: string | null;
  model: string | null;
  calibre: string | null;
  // Per-category structured attributes (P4.2) — keyed by
  // CategoryAttributeDef.key. Values are number | string | boolean.
  // Null / absent when the category has no attributes or none were
  // filled. Join against GET /categories/:id/attributes for labels +
  // units to render the specifications table.
  attributes?: Record<string, unknown> | null;
  passFeeToBuyer: boolean;
  // Take a Shot offers, as an option available on every BUY_NOW/AUCTION
  // listing rather than a third selling mode (seller-set at listing time;
  // default true). The offer guard everywhere is `!acceptsOffers`.
  acceptsOffers: boolean;
  // Owner-only: the hidden auto-accept/auto-decline thresholds are
  // returned by GET /listings/:id ONLY to the seller (edit-form
  // prefill), so they're optional on the shared type — absent from the
  // public/anonymous payload.
  autoAcceptThreshold?: number | null;
  autoDeclineThreshold?: number | null;
  // SWOP honest-value anchor (public by design — negotiation display).
  declaredValueCents?: number | null;
  // Claude moderation fields. decision/reasons/autoFixApplied come back ONLY
  // to the owner (their moderation banner); confidence/reviewedAt/
  // originalDescription are admin-only and never on this endpoint. All
  // optional — absent from the public payload.
  claudeDecision?:
    | 'APPROVE'
    | 'AUTO_FIX_AND_APPROVE'
    | 'REJECT'
    | 'HUMAN_REVIEW'
    | null;
  claudeConfidence?: number | null;
  claudeReasons?: string[];
  claudeReviewedAt?: string | null;
  claudeAutoFixApplied?: boolean;
  claudeOriginalDescription?: string | null;
  // Auction fields
  // Owner-only hidden reserve (edit-form prefill); never in the public payload.
  reservePrice?: number | null;
  buyNowPrice: number | null;
  isFeatured: boolean;
  currentBid: number | null;
  // Never exposed publicly (reveals the current high bidder's identity).
  currentBidderId?: string | null;
  bidCount: number;
  reserveMet: boolean;
  startTime: string | null;
  endTime: string | null;
  durationDays: number | null;
  endedAt: string | null;
  categoryId: string;
  sellerId: string;
  category: Category;
  seller: ListingSeller;
  images: ListingImage[];
  /** One optional clip (marketplace video, added 2026-10-19). */
  video?: ListingVideo | null;
  createdAt: string;
  updatedAt: string;
  /** Aggregated social-proof — how many users have saved this listing
   * to their wishlist. Set by the backend's `_count: { wishlistedBy: true }`
   * on listing detail AND every browse/collection path, so cards can render
   * the same count as the PDP. Aggregate only; the savers are never named. */
  _count?: { wishlistedBy?: number };
}

export interface BrowseResponse {
  listings: Listing[];
  total: number;
  page: number;
  limit: number;
}



// P5.6 — sold-price comps for a category. Only `count` is guaranteed; the
// price fields are present only when count >= the server's min-comps gate
// (below that the range is withheld for POPIA + statistical honesty). All
// amounts are ZAR cents, per-unit. Aggregates only — the API never returns
// individual sale rows (that would enable competitor re-identification).
export interface SoldComps {
  count: number;
  low?: number;
  high?: number;
  median?: number;
}

// P5.7 — a brand that clears the min-listings gate and gets its own landing
// page. `slug` powers /brand/[slug]; `label` is the display casing.
export interface BrandSummary {
  slug: string;
  label: string;
  count: number;
}

export type PaymentStatus = 'HELD' | 'PENDING_ADMIN_VERIFICATION' | 'RELEASED' | 'DISPUTED' | 'REFUNDED';
export type ShippingMethod =
  | 'COURIER'           // Door-to-door courier via Bob Go (non-firearm). The
                        // ONLY courier rail; the platform books the cheapest
                        // Bob Go door rate for the parcel and route.
  | 'DEALER_TRANSFER'   // Routed through a SAPS-licensed dealer (firearm)
  | 'PRIVATE_ARRANGE'   // Buyer + seller arrange in-person transfer at a dealer
  | 'COLLECTION'        // In-person collection from the seller — no courier
  | 'ON_SITE_SERVICE';  // Hunting Packages / Experiences — future-dated on-site
                        // service. No courier, no parcel; the buyer attends on
                        // the event date. Invisible to every courier sweep.
export type ShippingStatus = 'PENDING' | 'COLLECTED' | 'IN_TRANSIT' | 'OUT_FOR_DELIVERY' | 'READY_FOR_PICKUP' | 'DELIVERED' | 'DELIVERY_FAILED' | 'RETURNED';

/** One rendered money row. Cents; the label is server-chosen. */
export interface MoneyLine {
  label: string;
  cents: number;
}

/**
 * The money rows to SHOW, computed server-side by payments/fee-presentation.ts.
 *
 * ⚠️ RENDER THESE — do not re-derive a breakdown from the raw columns. We run
 * two opposite fee models that write identical columns: on a marked-up Marketplace
 * the commission and gateway fee are already INSIDE listingPrice and nothing is
 * deducted from the seller, while on an auction or offer they sit outside it.
 * Every surface that did its own arithmetic got one of the two wrong.
 */
export interface TransactionFeeBreakdown {
  buyer: {
    lines: MoneyLine[];
    totalLabel: string;
    total: number;
    balances: boolean;
  };
  seller: {
    grossLabel: string;
    gross: number;
    deductions: MoneyLine[];
    netLabel: string;
    net: number;
    feesInPrice: boolean;
    note: string;
    balances: boolean;
  };
}

export interface Transaction {
  id: string;
  listingId: string;
  /**
   * The multi-line order this transaction is a line of, or null/absent for a
   * single-item checkout.
   *
   * ⚠️ RATINGS BELONG TO THE ORDER ONCE THIS IS SET. A buyer rates a seller once
   * per order; the transaction page must send them to `/orders/{orderId}` rather
   * than offering a second, per-line rating the backend refuses. Defensive: an
   * older transaction response omits the field.
   */
  orderId?: string | null;
  buyerId: string;
  sellerId: string;
  /** Present on the single-transaction detail response. */
  feeBreakdown?: TransactionFeeBreakdown;
  listingPrice: number;
  commissionZar: number;
  processingFee: number;
  shippingCost: number;
  shippingHandlingCents: number;
  passFeeToBuyer: boolean;
  buyerTotal: number;
  sellerPayout: number;
  paymentStatus: PaymentStatus;
  gatewayCheckoutId: string | null;
  paidAt: string | null;
  releasedAt: string | null;
  shippingMethod: ShippingMethod | null;
  // Courier-only free-text note the buyer added at checkout ("leave at
  // reception"). Printed on the delivery label by the carrier; null on every
  // non-courier rail (dealer transfer / private arrangement / collection).
  deliveryInstructions?: string | null;
  shippingStatus: ShippingStatus | null;
  trackingReference: string | null;
  dispatchedAt: string | null;
  deliveredAt: string | null;
  // P5.2 platform-arranged dispatch — set when the platform books the
  // courier on seller-accept. carrierDropoffPin is the carrier's
  // collection PIN (seller-only; blanked for the buyer).
  // shipmentBookedAt present ⇒ a booking exists; Bob Go has no printable
  // label, so the seller writes the tracking reference on the parcel.
  carrierShipmentId: string | null;
  carrierDropoffPin: string | null;
  shipmentBookedAt: string | null;
  // P6.2 — per-seller shipping consolidation. When this line is a SIBLING of a
  // consolidated parcel, shipsWithId points at the "carrier" (main item) line
  // that owns the combined shipping fee, the booked waybill/PIN and the
  // tracking. Siblings mirror the carrier's dispatch/delivery status but carry
  // no waybill of their own (trackingReference stays null). shipsWith surfaces
  // just enough of the carrier for the order page to link across to it. Both
  // are null on a normal (non-consolidated) line and on the carrier itself.
  shipsWithId: string | null;
  shipsWith?: {
    id: string;
    trackingReference: string | null;
    shippingStatus: ShippingStatus | null;
  } | null;
  // Phase 5 — fulfilment. estimatedDeliveryAt = best-effort window set at
  // dispatch (null for non-courier). podReference = auto-captured carrier
  // delivery event; podProofUrl = optional uploaded delivery photo.
  estimatedDeliveryAt: string | null;
  podReference: string | null;
  podProofUrl: string | null;
  // TOK-7 — seller accept→dispatch state machine. acceptDeadlineAt =
  // paidAt + 48h (stamped at payment), dispatchDeadlineAt = acceptedAt
  // + 5d (stamped at accept). rejectedAt + rejectedReason set when
  // the seller declines the sale (triggers buyer refund).
  // acceptEscalatedAt is set by the 48h-no-accept escalation cron.
  acceptedAt: string | null;
  acceptDeadlineAt: string | null;
  dispatchDeadlineAt: string | null;
  rejectedAt: string | null;
  rejectedReason: string | null;
  acceptEscalatedAt: string | null;
  // Cancellation REQUEST (Phase 4 rework) — set when the buyer asks to cancel
  // a paid, undispatched order. The order is FROZEN (no accept/dispatch/payout)
  // until support resolves it with a fee-retained refund. While set (and
  // paymentStatus still HELD) the order renders as "Frozen — cancellation
  // requested".
  cancellationRequestedAt: string | null;
  cancellationRequestReason: string | null;
  dealerId: string | null;
  confirmedDeliveryAt: string | null;
  // PRIVATE_ARRANGE — set when the buyer accepted the hard-consent
  // screen at checkout. Used by the order page to gate the
  // contact-reveal card.
  privateArrangeAcceptedAt: string | null;
  // Private-arrange held-funds handover (Phase 4 W2): seller marks delivered,
  // buyer confirms received (releases the payout); auto-releases 5 days after
  // seller acceptance if nothing disputes.
  privateArrangeDeliveredAt: string | null;
  privateArrangeReceivedAt: string | null;
  /** Store-pickup collection timestamp; null for every other rail. */
  collectedAt?: string | null;
  // Dealer stock-in verification (firearm DEALER_TRANSFER only).
  // See backend/src/payments/dealer-verification.service.ts for the
  // lifecycle. Null on every other shipping method.
  dealerVerificationStatus:
    | 'PENDING_UPLOAD'
    | 'PENDING_CLAUDE'
    | 'PENDING_ADMIN_REVIEW'
    | 'APPROVED'
    | 'REJECTED'
    | null;
  dealerVerificationScore: number | null;
  dealerVerifiedAt: string | null;
  // Stocked-at dealer contact — captured at upload time, sent to
  // the buyer on APPROVED (per the new auto-payout flow). Null
  // until the seller uploads verification with the contact filled in.
  stockedAtDealerName: string | null;
  stockedAtDealerAddress: string | null;
  stockedAtDealerPhone: string | null;
  createdAt: string;
  updatedAt: string;
  listing: Listing;
  // Phone + the seller-side email are only populated on a paid
  // PRIVATE_ARRANGE — the backend blanks them on every other path so
  // a curious party can't pluck them out of the JSON.
  buyer: {
    // Public surfaces (order page chips, etc.) show @username per
    // platform policy. firstName/lastName remain for KYC-related
    // flows and shipping labels where the real name is required.
    username: string | null;
    firstName: string | null;
    lastName: string | null;
    email?: string | null;
    phone?: string | null;
  };
  seller: {
    username: string | null;
    firstName: string | null;
    lastName: string | null;
    email?: string | null;
    phone?: string | null;
  };
  dealer: { id: string; name: string; city: string } | null;
}

// Mirror of backend/src/shipping/shipping.types.ts → ShippingQuote.
// Returned by POST /shipping/quote and the delivery-options endpoints.
// priceCents is already the final buyer-facing delivery price (the backend
// includes its delivery margin); never add a second markup in the browser.
export interface ShippingQuote {
  serviceCode: string;
  serviceName: string;
  priceCents: number;
  /** Pure carrier rate; priceCents includes ALL Outdoor's handling. */
  carrierRateCents?: number;
  providerSlug?: string;
  serviceLevelCode?: string;
}

export interface FeeBreakdown {
  listingPrice: number;
  // ZAR cents. Courier rate locked at checkout time; 0 for firearm
  // listings (DEALER_TRANSFER / PRIVATE_ARRANGE don't use a courier).
  shippingCost: number;
  /** Seller-paid Success Fee on a Marketplace sale (seller commission on auctions). */
  commissionZar: number;
  processingFee: number;
  buyerTotal: number;
  sellerPayout: number;
}

// The 15-minute reservation the checkout page takes on a BUY_NOW listing.
// `serverNow` lets the countdown correct for a skewed client clock.
export interface CheckoutHold {
  holdId: string;
  listingId: string;
  quantity: number;
  expiresAt: string;
  serverNow: string;
}

export interface Rating {
  id: string;
  transactionId: string;
  stars: number;
  comment: string | null;
  // Seller's single public reply (null until they respond).
  sellerResponse: string | null;
  createdAt: string;
  // Username-only on public review surfaces (platform policy — real
  // names never on public-facing screens). Backend ratings.service.ts
  // selects only username.
  rater: {
    username: string | null;
    verification?: {
      phoneVerified: boolean;
      emailVerified: boolean;
      idVerified: boolean;
    };
  };
  transaction: { listing: { title: string } };
}

/**
 * The six real components of the trust score, each already capped at its own
 * maximum (sales 25, rating 25, delivery 20, dispatch 15, quality 10, age 5).
 *
 * ⚠️ SERVED, NOT DERIVED FROM THE TOTAL. The dashboard used to draw four of the
 * six bars as fixed percentages of `trustScore` (0.2/0.15/0.10/0.05), which
 * looked like real measurements and were not — a seller with a high score saw a
 * perfect dispatch bar whatever their dispatch record. Optional so an older
 * backend renders with the old approximate bars rather than crashing.
 */
export interface TrustComponents {
  sales: number;
  rating: number;
  delivery: number;
  dispatch: number;
  quality: number;
  age: number;
}

export interface TrustDashboard {
  trustScore: number;
  sellerTier: SellerTier;
  totalSales: number;
  /** Sales that actually completed — the honest figure for the sales bar. */
  completedSales?: number;
  averageRating: number | null;
  /** Ratings received, across the seller's whole history. */
  totalRatings?: number;
  /** The real per-component breakdown, when the backend serves it. */
  components?: TrustComponents;
  recentRatings: Rating[];
}

export type OfferStatus =
  | 'PENDING'
  | 'COUNTERED'
  | 'ACCEPTED'
  | 'REJECTED'
  | 'WITHDRAWN'
  | 'EXPIRED'
  | 'CONVERTED';

export interface Offer {
  id: string;
  listingId: string;
  buyerId: string;
  offerAmount: number;
  counterAmount: number | null;
  /**
   * Units the buyer offered for (integer, default 1). `offerAmount` and
   * `counterAmount` are PER-ITEM amounts; the total is
   * `(counterAmount ?? offerAmount) × quantity` (lib/offer-checkout.ts).
   */
  quantity: number;
  buyerNote: string | null;
  sellerNote: string | null;
  status: OfferStatus;
  expiresAt: string;
  transactionId: string | null;
  createdAt: string;
  updatedAt: string;
  listing: {
    id: string;
    title: string;
    // Drives the offer-checkout buyer total: a Marketplace offer adds no
    // buyer fee; an accepted auction offer keeps the unchanged 5% buyer share.
    listingType?: ListingType;
    /** Enriched for the accepted-offer basket line and checkout preview. */
    price?: number;
    category?: { slug: string; name?: string } | null;
    images: { url: string; isPrimary: boolean }[];
    // Drives the offer-checkout form's shipping routing. A firearm offer
    // must go DEALER_TRANSFER; the form hides courier options for it.
    isFirearm?: boolean;
    shippingMethods?: ShippingMethod[];
    // Collection-only listing — collected in person, no courier. When
    // set the form forces shippingMethods = ['COLLECTION'].
    collectionOnly?: boolean;
    // Requires a papers attestation at checkout (trailers / caravans).
    requiresPapers?: boolean;
    // Vicinity for the offer checkout's pre-payment acknowledgement — the
    // buyer must be told where the item is before paying, on this path as much
    // as on a straight Marketplace.
    province?: Province;
    publicLocality?: string | null;
    plannedDealerName?: string | null;
    plannedDealerLocation?: string | null;
    // Public-facing offer surfaces — username only per platform policy.
    // Backend offers.service.ts selects username + userId only.
    seller: { username: string | null; userId?: string; id?: string };
  };
  buyer?: {
    username: string | null;
    userId: string;
    totalSales: number;
  };
}

export interface Message {
  id: string;
  transactionId: string;
  senderId: string;
  content: string;
  wasModerated: boolean;
  readAt: string | null;
  createdAt: string;
}
