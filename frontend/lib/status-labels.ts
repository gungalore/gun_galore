// Human-friendly copy for the internal status codes that leak into
// user-facing pills. Cross-cutting audit flagged that the live UI
// shows raw enum values like "HELD" or "PENDING_ADMIN_VERIFICATION"
// — terms only the dev team understands. This module centralises the
// translation so every page renders the same friendly label.
//
// Each entry has:
//   - label: the short string to show in the pill (≤ 24 chars so the
//     pill doesn't wrap on mobile)
//   - tone:  semantic colour bucket (success / pending / error /
//     info / neutral) so cards can colour the pill without each
//     page maintaining its own STATUS_COLOR table
//   - hint:  optional one-sentence explanation we surface as a
//     tooltip or inline help — keeps the friendly label short while
//     still giving the curious user the "why" they need to trust the
//     status
//
// New status codes should be added here first; pages should not
// invent their own copy.

export type StatusTone = 'success' | 'pending' | 'error' | 'info' | 'neutral';

export interface StatusEntry {
  label: string;
  tone: StatusTone;
  hint?: string;
}

/**
 * Translator compatible with next-intl's `getTranslations` / `useTranslations`.
 * The keys below live in the shared `HelperLabels` message namespace.
 */
export type StatusTranslator = (
  key: string,
  values?: Record<string, string | number>,
) => string;

/** Message keys for one status entry, relative to the `HelperLabels` namespace. */
export interface StatusMessageKeys {
  label: string;
  hint?: string;
}

// Card-refund turnaround, as published on /refund-policy ("typically 3–7
// business days"). Two order surfaces used to quote different numbers
// (5–10 business days on the seller-rejected block, 3–7 working days on the
// buyer-cancel panel) for the exact same rail — a buyer who saw both learnt
// to trust neither. Every buyer-facing refund promise now interpolates this
// one string; the refund-policy page stays the source of truth it matches.
export const REFUND_ETA_COPY = '3–7 business days';
export const REFUND_ETA_COPY_KEY = 'refundEta';

/** Localised refund turnaround when a translator is supplied; English otherwise. */
export function refundEtaCopy(t?: StatusTranslator): string {
  return t ? t(REFUND_ETA_COPY_KEY) : REFUND_ETA_COPY;
}

const TONE_COLOR: Record<StatusTone, string> = {
  success: 'var(--success)',
  pending: '#d49a3a',
  error: 'var(--red)',
  info: '#6366f1',
  neutral: 'var(--text-tertiary)',
};

// PaymentStatus on the Transaction model.
export const PAYMENT_STATUS: Record<string, StatusEntry> = {
  HELD: {
    // Generic (method-agnostic) wording. The old copy promised "once the
    // buyer confirms delivery", which is simply untrue on a firearm
    // DEALER_TRANSFER (no confirm button exists — release happens on
    // dealer stock-in verification) and slightly off for in-person
    // collection. Render sites that know the shipping method should call
    // paymentStatusHint() below for the precise sentence; this stays as
    // the honest fallback for surfaces that don't.
    label: 'Paid — awaiting delivery',
    tone: 'pending',
    hint: 'The order is paid and protected while the sale completes. The seller is paid once the hand-over is confirmed — usually within a few days.',
  },
  PENDING_ADMIN_VERIFICATION: {
    label: 'Verifying',
    tone: 'info',
    hint: 'Our team is reviewing this transaction. It moves to Paid — awaiting delivery once verification completes.',
  },
  RELEASED: {
    label: 'Payout released',
    tone: 'success',
    hint: 'Funds were released to the seller.',
  },
  DISPUTED: {
    label: 'Disputed',
    tone: 'error',
    hint: 'A dispute was raised. Our team is investigating before any funds move.',
  },
  REFUNDED: {
    label: 'Refunded',
    tone: 'neutral',
    hint: 'The buyer was refunded in full.',
  },
};

/**
 * Message keys for the payment-status table above. The exported English table
 * stays untouched for callers/tests without a translator; localised surfaces
 * pass a `HelperLabels` translator to `localizedPaymentStatus` or
 * `paymentStatusHint`.
 */
export const PAYMENT_STATUS_MESSAGE_KEYS: Record<string, StatusMessageKeys> = {
  HELD: { label: 'paymentHeldLabel', hint: 'paymentHeldHint' },
  PENDING_ADMIN_VERIFICATION: {
    label: 'paymentPendingAdminVerificationLabel',
    hint: 'paymentPendingAdminVerificationHint',
  },
  RELEASED: { label: 'paymentReleasedLabel', hint: 'paymentReleasedHint' },
  DISPUTED: { label: 'paymentDisputedLabel', hint: 'paymentDisputedHint' },
  REFUNDED: { label: 'paymentRefundedLabel', hint: 'paymentRefundedHint' },
};

/** The `HelperLabels` key for a status hint, including the shipping-method variants. */
export function paymentStatusHintKey(
  code: string | null | undefined,
  shippingMethod?: string | null,
): string | undefined {
  if (code === 'HELD') {
    if (shippingMethod === 'DEALER_TRANSFER') {
      return 'paymentHeldDealerTransferHint';
    }
    if (shippingMethod === 'COLLECTION') {
      return 'paymentHeldCollectionHint';
    }
    if (shippingMethod === 'ON_SITE_SERVICE') {
      return 'paymentHeldOnSiteServiceHint';
    }
  }
  return code ? PAYMENT_STATUS_MESSAGE_KEYS[code]?.hint : undefined;
}

/** Payment-status hint that knows how the item actually changes hands.
 *
 * Only HELD differs by shipping method — that's the status whose static
 * hint told a firearm buyer to wait for a "confirm delivery" button that
 * never renders for them (DEALER_TRANSFER releases on dealer stock-in
 * verification), and told a collection buyer about "delivery" when they're
 * driving out to fetch the item. Every other status reads the same on all
 * paths, so we fall through to the static table entry.
 *
 * Wording stays third-person ("the buyer") because the same pill is shown
 * on both /my/orders and /my/sales. */
export function paymentStatusHint(
  code: string | null | undefined,
  shippingMethod?: string | null,
  t?: StatusTranslator,
): string | undefined {
  if (t) {
    const key = paymentStatusHintKey(code, shippingMethod);
    if (key) return t(key);
  }
  if (code === 'HELD') {
    if (shippingMethod === 'DEALER_TRANSFER') {
      return "The order is paid and protected. A firearm has no delivery-confirmation step — the seller is paid once we've verified the firearm is booked into the receiving dealer's stock.";
    }
    if (shippingMethod === 'COLLECTION') {
      return 'The order is paid and protected. The seller is paid once the buyer confirms they have collected the item in person.';
    }
    if (shippingMethod === 'ON_SITE_SERVICE') {
      return 'The order is paid and protected. The seller is paid once the buyer confirms the booking went ahead.';
    }
  }
  return resolveStatus(PAYMENT_STATUS, code).hint;
}

// ListingStatus on the Listing model.
export const LISTING_STATUS: Record<string, StatusEntry> = {
  ACTIVE: { label: 'Live', tone: 'success' },
  PENDING_REVIEW: {
    label: 'Awaiting review',
    tone: 'pending',
    hint: 'Our team is reviewing this listing. Reviews can take up to 24 hours.',
  },
  DRAFT: { label: 'Draft', tone: 'neutral', hint: 'Not yet published.' },
  REJECTED: {
    label: 'Rejected',
    tone: 'error',
    hint: 'This listing was rejected. Open it to see why and resubmit.',
  },
  SOLD: { label: 'Sold', tone: 'info' },
  PAYMENT_PENDING: {
    label: 'Awaiting payment',
    tone: 'pending',
    hint: 'A buyer is in the payment flow — listing is reserved until they pay or the 24h window expires.',
  },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' },
  EXPIRED: { label: 'Expired', tone: 'neutral' },
  REMOVED: {
    label: 'Removed',
    tone: 'error',
    hint: 'Removed by an administrator.',
  },
  AUCTION_ENDED_NO_RESERVE: {
    label: 'Reserve not met',
    tone: 'neutral',
    hint: "The auction ended without reaching your reserve price — relist when you're ready.",
  },
  AUCTION_ENDED_NO_BIDS: {
    label: 'No bids',
    tone: 'neutral',
    hint: 'The auction ended with no bids placed.',
  },
};

/** Message keys for the listing-status labels and hints (`HelperLabels`). */
export const LISTING_STATUS_MESSAGE_KEYS: Record<string, StatusMessageKeys> = {
  ACTIVE: { label: 'listingActiveLabel' },
  PENDING_REVIEW: {
    label: 'listingPendingReviewLabel',
    hint: 'listingPendingReviewHint',
  },
  DRAFT: { label: 'listingDraftLabel', hint: 'listingDraftHint' },
  REJECTED: { label: 'listingRejectedLabel', hint: 'listingRejectedHint' },
  SOLD: { label: 'listingSoldLabel' },
  PAYMENT_PENDING: {
    label: 'listingPaymentPendingLabel',
    hint: 'listingPaymentPendingHint',
  },
  CANCELLED: { label: 'listingCancelledLabel' },
  EXPIRED: { label: 'listingExpiredLabel' },
  REMOVED: { label: 'listingRemovedLabel', hint: 'listingRemovedHint' },
  AUCTION_ENDED_NO_RESERVE: {
    label: 'listingAuctionEndedNoReserveLabel',
    hint: 'listingAuctionEndedNoReserveHint',
  },
  AUCTION_ENDED_NO_BIDS: {
    label: 'listingAuctionEndedNoBidsLabel',
    hint: 'listingAuctionEndedNoBidsHint',
  },
};

// ShippingStatus on the Transaction model.
export const SHIPPING_STATUS: Record<string, StatusEntry> = {
  PENDING: { label: 'Awaiting dispatch', tone: 'pending' },
  COLLECTED: { label: 'Collected', tone: 'info' },
  IN_TRANSIT: { label: 'In transit', tone: 'info' },
  OUT_FOR_DELIVERY: { label: 'Out for delivery', tone: 'info' },
  READY_FOR_PICKUP: { label: 'Ready for collection', tone: 'info', hint: 'The parcel is waiting at your chosen Pargo pickup point.' },
  DELIVERED: { label: 'Delivered', tone: 'success' },
  DELIVERY_FAILED: {
    label: 'Delivery failed',
    tone: 'error',
    hint: 'The courier could not complete delivery. Contact support if no re-attempt is scheduled.',
  },
  RETURNED: { label: 'Returned to sender', tone: 'neutral' },
};

/** Message keys for the shipping-status labels and hints (`HelperLabels`). */
export const SHIPPING_STATUS_MESSAGE_KEYS: Record<string, StatusMessageKeys> = {
  PENDING: { label: 'shippingPendingLabel' },
  COLLECTED: { label: 'shippingCollectedLabel' },
  IN_TRANSIT: { label: 'shippingInTransitLabel' },
  OUT_FOR_DELIVERY: { label: 'shippingOutForDeliveryLabel' },
  READY_FOR_PICKUP: {
    label: 'shippingReadyForPickupLabel',
    hint: 'shippingReadyForPickupHint',
  },
  DELIVERED: { label: 'shippingDeliveredLabel' },
  DELIVERY_FAILED: {
    label: 'shippingDeliveryFailedLabel',
    hint: 'shippingDeliveryFailedHint',
  },
  RETURNED: { label: 'shippingReturnedLabel' },
};

// OfferStatus on the Offer model.
export const OFFER_STATUS: Record<string, StatusEntry> = {
  PENDING: { label: 'Awaiting seller', tone: 'pending' },
  ACCEPTED: { label: 'Accepted', tone: 'success' },
  REJECTED: { label: 'Rejected', tone: 'neutral' },
  COUNTERED: { label: 'Countered', tone: 'info' },
  EXPIRED: { label: 'Expired', tone: 'neutral' },
  WITHDRAWN: { label: 'Withdrawn', tone: 'neutral' },
};

/** Message keys for the offer-status labels (`HelperLabels`). */
export const OFFER_STATUS_MESSAGE_KEYS: Record<string, StatusMessageKeys> = {
  PENDING: { label: 'offerPendingLabel' },
  ACCEPTED: { label: 'offerAcceptedLabel' },
  REJECTED: { label: 'offerRejectedLabel' },
  COUNTERED: { label: 'offerCounteredLabel' },
  EXPIRED: { label: 'offerExpiredLabel' },
  WITHDRAWN: { label: 'offerWithdrawnLabel' },
};

// KycStatus on the User model.
export const KYC_STATUS: Record<string, StatusEntry> = {
  UNVERIFIED: { label: 'Not verified', tone: 'neutral' },
  PENDING_REVIEW: { label: 'Under review', tone: 'pending' },
  VERIFIED: { label: 'Verified', tone: 'success' },
  REJECTED: {
    label: 'Verification failed',
    tone: 'error',
    hint: 'Verification was unsuccessful. Open profile for details and to retry.',
  },
};

/** Message keys for the seller-verification labels and hint (`HelperLabels`). */
export const KYC_STATUS_MESSAGE_KEYS: Record<string, StatusMessageKeys> = {
  UNVERIFIED: { label: 'verificationUnverifiedLabel' },
  PENDING_REVIEW: { label: 'verificationPendingReviewLabel' },
  VERIFIED: { label: 'verificationVerifiedLabel' },
  REJECTED: {
    label: 'verificationRejectedLabel',
    hint: 'verificationRejectedHint',
  },
};

/**
 * Resolve a status against its English table and, when a translator is given,
 * replace the label/hint with the approved `HelperLabels` copy. Unknown codes
 * keep the shared humanising fallback so raw enums never leak.
 */
export function localizedStatusEntry(
  table: Record<string, StatusEntry>,
  messageKeys: Record<string, StatusMessageKeys>,
  code: string | null | undefined,
  t?: StatusTranslator,
): StatusEntry {
  const entry = resolveStatus(table, code);
  if (!t || !code || !table[code]) return entry;
  const key = messageKeys[code];
  if (!key) return entry;
  return {
    ...entry,
    label: t(key.label),
    ...(key.hint ? { hint: t(key.hint) } : {}),
  };
}

export function localizedPaymentStatus(
  code: string | null | undefined,
  t?: StatusTranslator,
): StatusEntry {
  return localizedStatusEntry(PAYMENT_STATUS, PAYMENT_STATUS_MESSAGE_KEYS, code, t);
}

export function localizedListingStatus(
  code: string | null | undefined,
  t?: StatusTranslator,
): StatusEntry {
  return localizedStatusEntry(LISTING_STATUS, LISTING_STATUS_MESSAGE_KEYS, code, t);
}

export function localizedShippingStatus(
  code: string | null | undefined,
  t?: StatusTranslator,
): StatusEntry {
  return localizedStatusEntry(SHIPPING_STATUS, SHIPPING_STATUS_MESSAGE_KEYS, code, t);
}

export function localizedOfferStatus(
  code: string | null | undefined,
  t?: StatusTranslator,
): StatusEntry {
  return localizedStatusEntry(OFFER_STATUS, OFFER_STATUS_MESSAGE_KEYS, code, t);
}

export function localizedVerificationStatus(
  code: string | null | undefined,
  t?: StatusTranslator,
): StatusEntry {
  return localizedStatusEntry(KYC_STATUS, KYC_STATUS_MESSAGE_KEYS, code, t);
}

/** Resolve a status code against the given table; returns a neutral fallback
 * (with the raw code title-cased) if not present so we never render an empty
 * pill. */
export function resolveStatus(
  table: Record<string, StatusEntry>,
  code: string | null | undefined,
): StatusEntry {
  if (!code) return { label: '—', tone: 'neutral' };
  return (
    table[code] ?? {
      label: code
        .replace(/_/g, ' ')
        .toLowerCase()
        .replace(/\b\w/g, (c) => c.toUpperCase()),
      tone: 'neutral',
    }
  );
}

/** Resolve a tone to the CSS colour string we paint the pill text + halo
 * with. Background uses the same colour at 18% opacity (matches existing
 * inline patterns in /my/orders + /my/sales). */
export function toneColor(tone: StatusTone): string {
  return TONE_COLOR[tone];
}
