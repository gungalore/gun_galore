/**
 * The seller-safe range for a counter-offer.
 *
 * `Listing.price` is the seller's asking price on a fixed-price listing, but
 * on an auction it is the derived opening bid. Auction offers therefore keep
 * their existing no-ceiling behaviour: capping them at the opening bid would
 * make every live auction offer impossible to counter.
 */
export function counterAskingPrice(listing: {
  listingType?: string | null;
  price?: number | null;
}): number | null {
  if (listing.listingType === 'AUCTION') return null;
  return typeof listing.price === 'number' &&
    Number.isFinite(listing.price) &&
    listing.price > 0
    ? listing.price
    : null;
}

/** Amounts are ZAR cents. A counter is per item, exactly like the offer. */
export function counterOfferError(
  counterAmount: number,
  offerAmount: number,
  askingPrice: number | null,
): string | null {
  const rand = (cents: number) => `R ${(cents / 100).toFixed(2)}`;

  if (askingPrice !== null && offerAmount >= askingPrice) {
    return `This offer is already at or above your asking price of ${rand(askingPrice)} — accept it instead.`;
  }
  if (counterAmount <= offerAmount) {
    return 'A counter-offer must be higher than the buyer’s offer — if you’re happy with their price, use Accept.';
  }
  if (askingPrice !== null && counterAmount > askingPrice) {
    return `A counter-offer cannot be higher than your asking price of ${rand(askingPrice)}.`;
  }
  return null;
}
