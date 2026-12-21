// ────────────────────────────────────────────────────────────────────
// THE CART'S MONEY — ONE CATEGORY-WEIGHTED PLATFORM FEE PER ORDER.
//
// The category rate is weighted by each line's item value (price × quantity),
// not by delivery. The category-weighted rate applies to the first R75,000 of
// the whole base (items + delivery), then 7% on the excess, with ONE R10 floor.
// The arithmetic lives in lib/platform-fee.ts; this module only supplies the
// cart's lines. The backend charges the same shape in order-fee.ts.
// ────────────────────────────────────────────────────────────────────

import {
  marketplacePlatformFeeCents,
  platformFeeRateBpsForCategorySlug,
} from './platform-fee';

export interface CartTotals {
  /** Σ(unit price × quantity) across every line, ZAR cents. */
  itemsSubtotalCents: number;
  /** Σ chosen courier prices — one per seller accessories group. */
  shippingCents: number;
  /** The ONE Platform Fee for the whole cart. */
  platformFeeCents: number;
  /** What the buyer pays: items + delivery + platform fee. */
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
 * The whole-cart totals. Each line's category supplies its rate; a missing
 * category uses the standard 8% preview fallback until the cart refreshes the
 * metadata (the backend remains authoritative and charges the real category).
 * An empty cart is all zeros, never a lone R10 floor.
 */
export function cartTotalsForItems(
  items: ReadonlyArray<{
    price: number;
    quantity?: number;
    categorySlug?: string | null;
  }>,
  shippingCents = 0,
): CartTotals {
  const itemsSubtotalCents = cartItemsSubtotalCents(items);
  const shipping = wholeCents(shippingCents);
  const lines = items.map((item) => ({
    itemSubtotalCents: cartLineSubtotalCents(item),
    rateBps: platformFeeRateBpsForCategorySlug(item.categorySlug),
  }));
  const totalBase = itemsSubtotalCents + shipping;
  const platformFeeCents =
    totalBase > 0 ? marketplacePlatformFeeCents(lines, shipping) : 0;
  return {
    itemsSubtotalCents,
    shippingCents: shipping,
    platformFeeCents,
    totalCents: totalBase + platformFeeCents,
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
    categorySlug?: string | null;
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
