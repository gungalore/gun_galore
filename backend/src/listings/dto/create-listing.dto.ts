import {
  IsString,
  IsInt,
  IsEnum,
  IsBoolean,
  IsOptional,
  IsIn,
  IsArray,
  IsNumber,
  IsObject,
  ArrayMinSize,
  ArrayMaxSize,
  Min,
  Max,
  Length,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import {
  ListingType,
  Condition,
  Province,
  ShippingMethod,
} from '@prisma/client';

export class CreateListingDto {
  @IsString()
  @Length(5, 200)
  title: string;

  @IsString()
  @Length(10, 5000)
  description: string;

  // Required for BUY_NOW only. An AUCTION's opening bid is DERIVED from the
  // reserve (floor(reserve × 0.7) — see ListingsService.create), so a
  // client-sent auction price is ignored rather than trusted. Omit for
  // TAKE_A_SHOT (price-less — the buyer names a price).
  //
  // The second half of the condition still type-checks a supplied price on an
  // UPDATE (UpdateListingDto is PartialType(CreateListingDto), so a PATCH
  // often omits `listingType`) — otherwise any value would skip validation and
  // reach Prisma.
  @ValidateIf((o) => o.listingType === 'BUY_NOW' || o.price !== undefined)
  @IsInt()
  @Min(100)
  price?: number; // ZAR cents

  // UX-7 — optional compare-at / "was" price (ZAR cents). Display-only: shown
  // as a strikethrough + "% off" chip. NEVER enters fee/checkout math. The
  // service validates compareAt > price and caps it at 4× price (CPA s41
  // anti-anchoring), and only allows it on BUY_NOW listings.
  @IsOptional()
  @IsInt()
  @Min(100)
  compareAtPriceZarCents?: number; // ZAR cents

  @IsEnum(ListingType)
  listingType: ListingType;

  @IsString()
  categoryId: string;

  @IsEnum(Condition)
  condition: Condition;

  @IsEnum(Province)
  province: Province;

  // The province of the pickup address. Listing.province is DERIVED from this
  // when supplied, so the published province and the courier collection address
  // can never disagree. Optional for older clients, which fall back to
  // `province` above.
  @IsOptional()
  @IsEnum(Province)
  pickupProvince?: Province;

  @IsBoolean()
  passFeeToBuyer: boolean;

  /**
   * Whether this listing accepts offers ("Take a Shot").
   *
   * Not a listing type any more — any Marketplace or Auction listing can take
   * offers, and the seller decides per listing. Omitted means the schema
   * default (true), so an older client that does not send it still behaves
   * the way the operator asked for.
   */
  @IsOptional()
  @IsBoolean()
  acceptsOffers?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  make?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  model?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  calibre?: string;

  // ---- Firearm/barrel licence + serial -------------------------------
  // Required when the category is a firearm/barrel (enforced in
  // ListingsService.create). The seller types the serial; the serial +
  // licence proof photos are uploaded to Cloudinary BEFORE create, and
  // their URLs are passed here so Claude vision can verify at create time
  // that (a) the photo's serial matches the typed serial, (b) the
  // licence's serial matches it, (c) the licence holder matches the
  // seller, and (d) the licence isn't expired / inside 30 days.
  @IsOptional() @IsString() @MaxLength(60) serialNumber?: string;
  @IsOptional() @IsString() @MaxLength(500) serialPhotoUrl?: string;
  @IsOptional() @IsString() @MaxLength(500) licencePhotoUrl?: string;

  // ZAR cents; TAKE_A_SHOT only — auto-accepts offers at or above this amount
  @IsOptional()
  @IsInt()
  @Min(100)
  autoAcceptThreshold?: number;

  // ZAR cents; TAKE_A_SHOT only — offers at or below this are instantly
  // declined without notifying the seller (the lowball filter). Must sit
  // below autoAcceptThreshold when both are set (service-validated).
  @IsOptional()
  @IsInt()
  @Min(100)
  autoDeclineThreshold?: number;

  // Optional honest-value anchor in ZAR cents.
  @IsOptional()
  @IsInt()
  @Min(100)
  @Max(100_000_000)
  declaredValueCents?: number;

  // ---- AUCTION-only fields ----------------------------------------
  // Hidden reserve in ZAR cents. REQUIRED on a new auction — it is the only
  // price the seller sets; the opening bid is derived from it at 30% below,
  // and the reserve decides the longest duration the run may use. Optional at
  // the DTO layer only because the duration-dependent floor is checked in
  // ListingsService.create (a class-validator rule can't see the duration).
  @IsOptional()
  @IsInt()
  @Min(100)
  reservePrice?: number;

  // RETIRED. A fixed price on an auction had no buyer path and is rejected by
  // ListingsService.create(). Kept in the DTO only so an old client sending
  // it gets a clear 400 instead of a silent field-strip.
  @IsOptional()
  @IsInt()
  @Min(100)
  buyNowPrice?: number;

  // Auction duration in days. Required for AUCTION listings.
  @ValidateIf((o) => o.listingType === 'AUCTION')
  @IsInt()
  @IsIn([3, 5, 7, 14])
  durationDays?: number;

  // Paid placement (R150). Snapshot only — billing handled separately.
  @IsOptional()
  @IsBoolean()
  isFeatured?: boolean;

  // ---- Delivery + pickup address ---------------------------------------
  // At least one shipping method is required. For non-firearm categories
  // the valid value is COURIER; for firearms/barrels they are
  // DEALER_TRANSFER + PRIVATE_ARRANGE. The listings service additionally
  // enforces that firearm listings MUST include DEALER_TRANSFER (per
  // SAPS regulation + platform policy 2026-05-26).
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(2)
  @IsEnum(ShippingMethod, { each: true })
  shippingMethods?: ShippingMethod[];

  // Seller's consent to share their phone + email with the buyer for a
  // PRIVATE_ARRANGE handover (firearm transfer or goods). REQUIRED (must be
  // true) when shippingMethods includes PRIVATE_ARRANGE - the service
  // rejects the listing otherwise.
  @IsOptional()
  @IsBoolean()
  privateArrangeConsent?: boolean;

  // Optional consent to include the pickup address when the normal
  // PRIVATE_ARRANGE contact reveal unlocks. Ignored unless the listing offers
  // PRIVATE_ARRANGE.
  @IsOptional()
  @IsBoolean()
  sharePickupAddress?: boolean;

  // Where the seller plans to dealer-stock a firearm/barrel. MANDATORY
  // for firearm listings (2026-07-13) — the service requires all three
  // parts for firearms and composes them into the display string
  // `plannedDealerLocation`. Optional at the DTO layer (non-firearm
  // listings send none); ListingsService enforces presence for firearms.
  @IsOptional() @IsString() @MaxLength(120) plannedDealerName?: string;
  @IsOptional() @IsString() @MaxLength(60) plannedDealerProvince?: string;
  @IsOptional() @IsString() @MaxLength(120) plannedDealerArea?: string;
  // The gunshop picked via Google Places. PlaceId is the stable identifier;
  // lat/lng power the "≈560 km from you" distance the buyer sees. Optional
  // (older clients send only the three text parts above).
  @IsOptional() @IsString() @MaxLength(200) plannedDealerPlaceId?: string;
  @IsOptional() @IsNumber() plannedDealerLat?: number;
  @IsOptional() @IsNumber() plannedDealerLng?: number;
  // Dealer contact details, captured from Google Places (New) or typed
  // manually. Used to verify the dealer and send the dealer-portal link;
  // never published on the listing.
  @IsOptional() @IsString() @MaxLength(300) plannedDealerAddress?: string;
  @IsOptional() @IsString() @MaxLength(40) plannedDealerPhone?: string;
  @IsOptional() @IsString() @MaxLength(300) plannedDealerWebsite?: string;
  @IsOptional() @IsString() @MaxLength(200) plannedDealerEmail?: string;
  // Legacy/derived display string. Server-composed from the three parts
  // above; accepted but ignored on input (kept for backward compat).
  @IsOptional() @IsString() @MaxLength(200) plannedDealerLocation?: string;

  // P3 — papers attestation for NaTIS-registered goods (trailers / off-road
  // caravans). Must be explicitly true when the category has requiresPapers;
  // ListingsService.create re-checks the category flag server-side and
  // refuses without it. Boolean only — we never collect or store the actual
  // registration documents (POPIA). NOT a Listing column — update() strips it.
  @IsOptional()
  @IsBoolean()
  collectionPapersAttested?: boolean;

  // P5.4 — seller's OPTIONAL "tested & working" claim for electronics/appliance
  // categories (Category.showTestedWorkingAttestation). The seller's own
  // statement, never a GG certification (CPA s41). ListingsService.create
  // re-checks the category flag + stamps testedWorkingAttestedAt. Boolean only.
  // NOT a Listing column — update() strips it.
  @IsOptional()
  @IsBoolean()
  testedWorkingAttested?: boolean;

  @IsOptional() @IsString() @MaxLength(120) pickupBuilding?: string;
  @IsOptional() @IsString() @MaxLength(200) pickupStreet?: string;
  @IsOptional() @IsString() @MaxLength(200) pickupAddress2?: string;
  @IsOptional() @IsString() @MaxLength(120) pickupSuburb?: string;
  @IsOptional() @IsString() @MaxLength(120) pickupCity?: string;
  @IsOptional() @IsString() @MaxLength(10) pickupPostalCode?: string;
  @IsOptional() @IsNumber() pickupLat?: number;
  @IsOptional() @IsNumber() pickupLng?: number;

  // Parcel weight + dimensions for the courier rate API. Required for
  // non-firearm listings (validated at app level in ListingsService); the
  // DTO marks them optional so a firearm listing can still submit cleanly.
  @IsOptional() @IsNumber() weightGrams?: number;
  @IsOptional() @IsNumber() lengthCm?: number;
  @IsOptional() @IsNumber() widthCm?: number;
  @IsOptional() @IsNumber() heightCm?: number;

  // Inventory / stock (Phase 8a). Only honoured for BUY_NOW non-firearm
  // listings; >1 opts the listing into multi-unit inventory tracking.
  @IsOptional() @IsInt() @Min(1) quantityAvailable?: number;

  // P4.2 — per-listing attribute VALUES: a free-form { attributeKey: value }
  // object validated in ListingsService against the category's effective
  // CategoryAttribute definitions (class-validator can't know the category's
  // schema, so per-key type/required/option checks live in the service).
  // Only the CLEANED result is ever persisted to Listing.attributes.
  @IsOptional()
  @IsObject()
  attributes?: Record<string, unknown>;

  // Number of photos the frontend is about to upload AFTER the create
  // call returns. We use this to fail-fast at create-time when the
  // seller has zero staged images — before this gate, photos uploaded
  // separately could silently fail and leave a published listing with
  // no photos at all. The frontend uploads each file one-by-one
  // POST'ing to /listings/:id/images and is responsible for surfacing
  // any per-file failures.
  // The photo still failed after the automatic mask. Safe by design:
  // it can only keep the listing hidden in the admin queue, never publish it.
  @IsOptional()
  @IsBoolean()
  forceReview?: boolean;

  @IsInt()
  @Min(1, { message: 'Add at least one photo before publishing.' })
  imageCount: number;

  // ---- Sell-form server draft publish ---------------------------------
  // When the seller publishes from the server draft, the staged photos are
  // already in Cloudinary. `draftId` names the caller-owned, non-expired
  // draft; `stagedImageIds` lists every staged LISTING_IMAGE id in publish
  // order (its length must equal imageCount and it must cover all staged
  // listing photos); the proof ids resolve to the same serialPhotoUrl /
  // licencePhotoUrl fields the existing Claude vision check reads.
  // All optional so the non-draft POST /listings flow is unchanged.
  @IsOptional()
  @IsString()
  @MaxLength(100)
  draftId?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  stagedImageIds?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(100)
  stagedSerialProofId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  stagedLicenceProofId?: string;
}
