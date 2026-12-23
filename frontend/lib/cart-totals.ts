// ────────────────────────────────────────────────────────────────────
// THE CART'S BUYER TOTAL — items + optional delivery, nothing else.
//
// The Success Fee is now deducted from the seller's payout, never added to
// the buyer's cart. Delivery prices come from the courier quote and are
// already the buyer-facing all-in figure. The backend remains authoritative.
// ────────────────────────────────────────────────────────────────────

export interface CartTotals {
  /** Σ(unit price × quantity) across every line, ZAR cents. */
  itemsSubtotalCents: number;
  /** Σ chosen courier prices — one per seller accessories group. */
  shippingCents: number;
  /** What the buyer pays: items + delivery. */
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

/** The whole-cart buyer total. An empty cart is all zeros. */
export function cartTotalsForItems(
  items: ReadonlyArray<{
    price: number;
    quantity?: number;
  }>,
  shippingCents = 0,
): CartTotals {
  const itemsSubtotalCents = cartItemsSubtotalCents(items);
  const shipping = wholeCents(shippingCents);
  return {
    itemsSubtotalCents,
    shippingCents: shipping,
    totalCents: itemsSubtotalCents + shipping,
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
): CartTotals & { remainingItems: number } {
  const remaining = items.filter((item) => item.listingId !== removedListingId);
  return {
    ...cartTotalsForItems(remaining, remainingShippingCents),
    remainingItems: remaining.length,
  };
}
