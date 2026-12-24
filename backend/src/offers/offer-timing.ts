// Offer / counter response windows, in one dependency-free module so the
// offer engine and tests (including the sale-deadline projection spec) can
// read the same numbers without pulling in the whole offers module graph.
// offers.service.ts re-exports these names.

/** Hours a seller has to respond to a PENDING offer. */
export const OFFER_TTL_HOURS = 48;

/**
 * Hours a buyer has to respond to a COUNTERED offer.
 * ⚠️ Frontend copy mirrors this value — keep in sync when changing:
 *   frontend/app/my/offers/page.tsx ("24 hours to act on a counter" +
 *   the ExpiryCountdown on COUNTERED cards).
 */
export const COUNTER_TTL_HOURS = 24;
