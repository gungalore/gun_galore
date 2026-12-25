/**
 * Read-only shapes for the Admin Support listing case file.
 *
 * These mirror `AdminService.getListingDossier` after the Support-hub
 * extension. They are deliberately local to the listing report (the shared
 * `admin-api.ts` belongs to the rest of the console) and deliberately
 * defensive: every array is optional, every scalar may be null, and each
 * object keeps an index signature so an unexpected field is still visible to
 * the report's loose-extras fallback instead of being dropped.
 */

export interface AdminListingPersonRef {
  id?: string | null;
  username?: string | null;
  [key: string]: unknown;
}

export interface AdminListingSeller extends AdminListingPersonRef {
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
  phone?: string | null;
  sellerTier?: string | null;
  kycStatus?: string | null;
  trustScore?: number | null;
  isBanned?: boolean | null;
  bannedAt?: string | null;
  accountClosedAt?: string | null;
  sellingBannedAt?: string | null;
}

export interface AdminListingCategory {
  id: string;
  name?: string | null;
  isFirearm?: boolean | null;
  [key: string]: unknown;
}

export interface AdminListingImage {
  id: string;
  url?: string | null;
  publicId?: string | null;
  order?: number | null;
  isPrimary?: boolean | null;
  createdAt?: string | null;
  [key: string]: unknown;
}

export interface AdminListingVideo {
  id: string;
  url?: string | null;
  publicId?: string | null;
  thumbnailUrl?: string | null;
  durationSeconds?: number | null;
  width?: number | null;
  height?: number | null;
  audioEnabled?: boolean | null;
  isHero?: boolean | null;
  status?: string | null;
  moderationReasons?: string[] | null;
  reviewedAt?: string | null;
  reviewedById?: string | null;
  createdAt?: string | null;
  [key: string]: unknown;
}

export interface AdminListing {
  id: string;
  title: string;
  [key: string]: unknown;

  referenceNumber?: string | null;
  description?: string | null;
  status?: string | null;
  listingType?: string | null;
  condition?: string | null;
  categoryId?: string | null;
  sellerId?: string | null;
  price?: number | null;
  sellerAskCents?: number | null;
  compareAtPriceZarCents?: number | null;
  make?: string | null;
  model?: string | null;
  calibre?: string | null;
  attributes?: unknown;
  province?: string | null;
  pickupProvince?: string | null;
  publicLocality?: string | null;
  weightGrams?: number | null;
  lengthCm?: number | null;
  widthCm?: number | null;
  heightCm?: number | null;
  serialNumber?: string | null;
  serialPhotoUrl?: string | null;
  licencePhotoUrl?: string | null;
  licenceHolderName?: string | null;
  licenceExpiresAt?: string | null;
  firearmType?: string | null;
  reservePrice?: number | null;
  currentBid?: number | null;
  currentBidderId?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  endedAt?: string | null;
  expiresAt?: string | null;
  soldAt?: string | null;
  listedAt?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  lastRenewedAt?: string | null;
  archivedAt?: string | null;
  mediaPurgedAt?: string | null;
  claudeDecision?: string | null;
  claudeConfidence?: number | null;
  claudeReasons?: string[] | null;
  claudeReviewedAt?: string | null;
  claudeOriginalDescription?: string | null;
  claudeAutoFixApplied?: boolean | null;
  adminReviewedById?: string | null;
  adminReviewedAt?: string | null;
  adminOverrideReason?: string | null;
  images?: AdminListingImage[] | null;
  video?: AdminListingVideo | null;
  seller?: AdminListingSeller | null;
  category?: AdminListingCategory | null;
  _count?: Record<string, number | null | undefined> | null;
}

export interface AdminListingOffer {
  id: string;
  offerAmount?: number | null;
  counterAmount?: number | null;
  quantity?: number | null;
  buyerNote?: string | null;
  sellerNote?: string | null;
  status?: string | null;
  attemptCount?: number | null;
  metAutoAccept?: boolean | null;
  rejectReason?: string | null;
  rejectNote?: string | null;
  expiresAt?: string | null;
  transactionId?: string | null;
  sellerRemindedAt?: string | null;
  buyerPayRemindedAt?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  buyer?: AdminListingPersonRef | null;
  [key: string]: unknown;
}

export interface AdminListingBid {
  id: string;
  amount?: number | null;
  maxAmount?: number | null;
  isWinner?: boolean | null;
  createdAt?: string | null;
  bidder?: AdminListingPersonRef | null;
  [key: string]: unknown;
}

export interface AdminListingWatcher {
  id: string;
  createdAt?: string | null;
  user?: AdminListingPersonRef | null;
  [key: string]: unknown;
}

export interface AdminListingOrderSummary {
  id?: string | null;
  orderReference?: string | null;
  status?: string | null;
  paymentMethod?: string | null;
  buyerTotal?: number | null;
  paidAt?: string | null;
  createdAt?: string | null;
  [key: string]: unknown;
}

export interface AdminListingTransaction {
  id: string;
  orderId?: string | null;
  orderReference?: string | null;
  paymentStatus?: string | null;
  paymentProvider?: string | null;
  feeModel?: string | null;
  quantity?: number | null;
  listingPrice?: number | null;
  commissionZar?: number | null;
  processingFee?: number | null;
  shippingCost?: number | null;
  shippingHandlingCents?: number | null;
  shippingStatus?: string | null;
  shippingMethod?: string | null;
  trackingReference?: string | null;
  buyerTotal?: number | null;
  sellerPayout?: number | null;
  refundedAmount?: number | null;
  createdAt?: string | null;
  paidAt?: string | null;
  acceptedAt?: string | null;
  releasedAt?: string | null;
  dispatchedAt?: string | null;
  deliveredAt?: string | null;
  cancelledByBuyerAt?: string | null;
  buyer?: AdminListingPersonRef | null;
  seller?: AdminListingPersonRef | null;
  order?: AdminListingOrderSummary | null;
  /** Some older payloads used `orders`; kept loose so the card can read it. */
  orders?: AdminListingOrderSummary | null;
  [key: string]: unknown;
}

export interface AdminListingAuditEvent {
  id: string;
  action?: string | null;
  oldValue?: unknown;
  newValue?: unknown;
  reason?: string | null;
  createdAt?: string | null;
  adminUser?: { email?: string | null; [key: string]: unknown } | null;
  [key: string]: unknown;
}

export interface AdminListingQuestion {
  id: string;
  askerId?: string | null;
  question?: string | null;
  answer?: string | null;
  answeredByUserId?: string | null;
  answeredAt?: string | null;
  autoAnsweredFromQuestionId?: string | null;
  invalidatedAt?: string | null;
  status?: string | null;
  questionDecision?: string | null;
  questionReason?: string | null;
  reportedCount?: number | null;
  isPublic?: boolean | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  asker?: AdminListingPersonRef | null;
  answeredByUser?: AdminListingPersonRef | null;
  [key: string]: unknown;
}

export interface AdminListingInquiryMedia {
  id: string;
  kind?: string | null;
  url?: string | null;
  publicId?: string | null;
  thumbnailUrl?: string | null;
  durationSeconds?: number | null;
  width?: number | null;
  height?: number | null;
  createdAt?: string | null;
  [key: string]: unknown;
}

/**
 * The admin-only message projection shared by inquiry and transaction
 * threads. `originalContent` is the raw pre-moderation copy and belongs to
 * the operator screen only.
 */
export interface AdminListingThreadMessage {
  id: string;
  senderId?: string | null;
  sender?: { id?: string | null; username?: string | null } | null;
  content?: string | null;
  originalContent?: string | null;
  wasModerated?: boolean | null;
  readAt?: string | null;
  createdAt?: string | null;
  media?: AdminListingInquiryMedia[] | null;
  [key: string]: unknown;
}

export interface AdminListingFaq {
  id?: string | null;
  question?: string | null;
  answer?: string | null;
  hiddenAt?: string | null;
  generatedAt?: string | null;
  updatedAt?: string | null;
  inquiryId?: string | null;
  [key: string]: unknown;
}

export interface AdminListingInquiry {
  id: string;
  listingId?: string | null;
  buyerId?: string | null;
  sellerId?: string | null;
  buyer?: AdminListingSeller | null;
  seller?: AdminListingSeller | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  lastMessageAt?: string | null;
  sellerFirstReplyAt?: string | null;
  faq?: AdminListingFaq | null;
  messages?: AdminListingThreadMessage[] | null;
  [key: string]: unknown;
}

export interface AdminListingTransactionThread {
  transactionId: string;
  orderId?: string | null;
  orderReference?: string | null;
  buyer?: AdminListingPersonRef | null;
  seller?: AdminListingPersonRef | null;
  messages?: AdminListingThreadMessage[] | null;
  [key: string]: unknown;
}

export interface AdminListingComplaintPhoto {
  id: string;
  url?: string | null;
  mediaType?: string | null;
  thumbnailUrl?: string | null;
  durationSeconds?: number | null;
  order?: number | null;
  createdAt?: string | null;
  [key: string]: unknown;
}

export interface AdminListingComplaint {
  id: string;
  referenceNumber?: string | null;
  category?: string | null;
  subject?: string | null;
  body?: string | null;
  status?: string | null;
  outcome?: string | null;
  drovePayoutHold?: boolean | null;
  role?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  resolvedAt?: string | null;
  transactionId?: string | null;
  user?: AdminListingPersonRef | null;
  photos?: AdminListingComplaintPhoto[] | null;
  [key: string]: unknown;
}

export interface AdminListingDossier {
  listing: AdminListing;
  offers?: AdminListingOffer[] | null;
  bids?: AdminListingBid[] | null;
  watchers?: AdminListingWatcher[] | null;
  transactions?: AdminListingTransaction[] | null;
  auditEvents?: AdminListingAuditEvent[] | null;
  questions?: AdminListingQuestion[] | null;
  inquiries?: AdminListingInquiry[] | null;
  transactionThreads?: AdminListingTransactionThread[] | null;
  complaints?: AdminListingComplaint[] | null;
  wishlistCount?: number | null;
  /** Legacy convenience field; the report also reads listing._count. */
  faqs?: AdminListingFaq[] | null;
}
