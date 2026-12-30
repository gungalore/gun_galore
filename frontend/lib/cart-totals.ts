// ────────────────────────────────────────────────────────────────────
// THE CART'S BUYER TOTAL — items + shipping + shipping handling.
//
// The Success Fee is deducted from the seller's payout, never added to the
// buyer's cart. The cart shows ONE consolidated Shipping line and ONE
// consolidated Shipping handling line. The backend remains authoritative.
// ────────────────────────────────────────────────────────────────────

export interface CartTotals {
  /** Σ(unit price × quantity) across every line, ZAR cents. */
  itemsSubtotalCents: number;
  /** Σ carrier rates at their pure remittance value. */
  shippingCents: number;
  /** Σ ALL Outdoor's 10% shipping handling. */
  shippingHandlingCents: number;
  /** What the buyer pays: items + shipping + shipping handling. */
  totalCents: number;
}

/** Non-negative whole cents from untrusted API/localStorage input. */
export function wholeCents(value: number | null | undefined): number {
  const n = Math.round(Number(value ?? 0));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** Line subtotal for one cart line (unit price × units). */
export function cartLineSubtotalCents(item: {
  price: number;
  quantity?: number;
}): number {
  const units = Math.max(1, Math.floor(Number(item.quantity ?? 1)) || 1);
  return wholeCents(item.price) * units;
}

/** Items subtotal across the whole cart, in cents. */
export function cartItemsSubtotalCents(
  items: ReadonlyArray<{ price: number; quantity?: number }>,
): number {
  return items.reduce((sum, item) => sum + cartLineSubtotalCents(item), 0);
}

/**
 * Split each chosen courier option into the carrier's rate and ALL Outdoor's
 * handling. The API's `priceCents` is the all-in buyer price and
 * `carrierRateCents` is the pure remittance; older payloads without the latter
 * fall back to treating the full price as shipping, never inventing a fee.
 */
export function shippingSplitCents(
  choices: ReadonlyArray<
    { priceCents: number; carrierRateCents?: number } | null | undefined
  >,
): { shippingCents: number; shippingHandlingCents: number } {
  let shippingCents = 0;
  let shippingHandlingCents = 0;
  for (const choice of choices) {
    if (!choice) continue;
    const allIn = wholeCents(choice.priceCents);
    const carrier =
      typeof choice.carrierRateCents === 'number' &&
      Number.isFinite(choice.carrierRateCents)
        ? Math.min(allIn, wholeCents(choice.carrierRateCents))
        : allIn;
    shippingCents += carrier;
    shippingHandlingCents += allIn - carrier;
  }
  return { shippingCents, shippingHandlingCents };
}

/** The whole-cart buyer total. An empty cart is all zeros. */
export function cartTotalsForItems(
  items: ReadonlyArray<{
    price: number;
    quantity?: number;
  }>,
  shippingCents = 0,
  shippingHandlingCents = 0,
): CartTotals {
  const itemsSubtotalCents = cartItemsSubtotalCents(items);
  const shipping = wholeCents(shippingCents);
  const handling = wholeCents(shippingHandlingCents);
  return {
    itemsSubtotalCents,
    shippingCents: shipping,
    shippingHandlingCents: handling,
    totalCents: itemsSubtotalCents + shipping + handling,
  };
}

/**
 * Totals after removing one line locally. The caller supplies the shipping
 * that still applies — a removed line's seller group may have lost its only
 * courier parcel.
 */
export function cartTotalsAfterRemoval(
  items: ReadonlyArray<{
    price: number;
    quantity?: number;
    listingId: string;
  }>,
  removedListingId: string,
  remainingShippingCents: number,
  remainingHandlingCents = 0,
): CartTotals & { remainingItems: number } {
  const remaining = items.filter((item) => item.listingId !== removedListingId);
  return {
    ...cartTotalsForItems(
      remaining,
      remainingShippingCents,
      remainingHandlingCents,
    ),
    remainingItems: remaining.length,
  };
}
