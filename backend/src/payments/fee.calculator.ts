import { Injectable } from '@nestjs/common';

// ────────────────────────────────────────────────────────────────────
// THE MARKETPLACE PLATFORM FEE — CATEGORY-BASED, BUYER-PAID.
//
// The seller asks for a price and receives it in full. At checkout the
// buyer pays ONE Platform Fee on (item subtotal + delivery). The rate is
// set by the listing's TOP-LEVEL category; every child inherits its root
// (for example `optics--rifle-scopes` uses the `optics` rate).
//
// Rates are integer basis points (700 = 7%) so the weighted calculation
// can stay exact until the one final cents rounding step. See
// `marketplacePlatformFeeCents` for the complete arithmetic.
// ────────────────────────────────────────────────────────────────────

/**
 * Marketplace rate by ROOT category slug, in basis points.
 *
 * The rate card is deliberately grouped by the economics of the category:
 *   7% — higher-ticket, price-sensitive equipment;
 *   8% — the standard core outdoor range;
 *   9% — accessories, consumables and apparel.
 *
 * `ammo` is inactive today (live ammunition cannot be listed). Its entry
 * keeps the whole root tree mapped so reactivating it cannot silently give
 * it a cheaper/default rate.
 */
export const PLATFORM_FEE_RATE_BPS = {
  'air-rifles': 700,
  ammo: 900,
  'cleaning-equipment': 900,
  firearms: 700,
  'gun-smithing-parts': 700,
  optics: 700,
  'reloading-components': 900,
  'shooting-accessories': 900,
  fishing: 800,
  'camping-outdoor': 800,
  knives: 800,
  'self-defence': 800,
  paintball: 900,
  'reloading-equipment': 700,
  overlanding: 700,
  hunting: 800,
  'outdoor-clothing-footwear': 900,
  'archery-bowhunting': 700,
  'military-collectibles': 800,
  'border-war-collection': 800,
  'replicas-and-display-props': 800,
} as const satisfies Readonly<Record<string, number>>;

export type PlatformFeeCategorySlug = keyof typeof PLATFORM_FEE_RATE_BPS;

/** Standard rate for an unmapped/new root and the all-free-items fallback. */
export const DEFAULT_PLATFORM_FEE_RATE_BPS = 800;

/** Floor on the Platform Fee, applied ONCE per order and never above its base. */
export const MIN_COMMISSION_CENTS = 1_000; // R10

/**
 * The high-value tail: the blended category rate applies to the first
 * R75,000 of the order base, and 7% applies to the excess. This keeps a very
 * large order from paying a 9% rate on the full amount while still covering
 * the percentage cost of collecting it.
 */
export const HIGH_VALUE_THRESHOLD_CENTS = 7_500_000; // R75,000
export const HIGH_VALUE_RATE_BPS = 700; // 7%

// Auctions keep their separate flat 10% Platform Fee, split 5% / 5%.
export const AUCTION_SPLIT_RATE = 0.05;

// P6.4 — GG shipping handling margin. RETIRED 2026-10-23.
//
// Retained so historical Transaction.shippingHandlingCents rows still read
// correctly (old rows carry their margin; new rows are zero).
export const SHIPPING_HANDLING_RATE = 0;

/**
 * The delivery margin in cents. Always 0 for sales priced after 2026-10-23.
 */
export function shippingHandlingCentsFor(carrierRateCents: number): number {
  return Math.max(0, Math.round(Math.max(0, carrierRateCents) * SHIPPING_HANDLING_RATE));
}

/** What the buyer sees for delivery: the courier's live rate, no margin. */
export function displayShippingCents(carrierRateCents: number): number {
  const rate = Math.max(0, Math.round(carrierRateCents));
  return rate + shippingHandlingCentsFor(rate);
}

/**
 * Resolve the Marketplace rate (basis points) for a category slug.
 *
 * A leaf slug is `root--child`, so the root is everything before the first
 * `--`. A root slug is returned as-is. An unknown/new category uses the
 * standard 8% fallback rather than accidentally getting a discounted rate.
 */
export function platformFeeRateBpsForCategorySlug(
  categorySlug: string | null | undefined,
): number {
  if (!categorySlug) return DEFAULT_PLATFORM_FEE_RATE_BPS;
  const normalized = categorySlug.trim().toLowerCase();
  if (!normalized) return DEFAULT_PLATFORM_FEE_RATE_BPS;
  const separator = normalized.indexOf('--');
  const root = separator === -1 ? normalized : normalized.slice(0, separator);
  const rates: Readonly<Record<string, number>> = PLATFORM_FEE_RATE_BPS;
  return Object.prototype.hasOwnProperty.call(rates, root)
    ? rates[root]
    : DEFAULT_PLATFORM_FEE_RATE_BPS;
}

/**
 * One Marketplace line as the fee calculator needs it.
 *
 * `itemSubtotalCents` is the seller's price (or accepted offer price) times
 * quantity, BEFORE delivery. `rateBps` is the resolved category rate.
 */
export interface MarketplaceFeeLine {
  itemSubtotalCents: number;
  rateBps: number;
}

/** Non-negative whole cents. Inputs outside the safe integer range are rejected. */
function cents(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.max(0, Math.round(value));
  if (!Number.isSafeInteger(rounded)) {
    throw new RangeError('fee calculator: amount must be a safe number of cents');
  }
  return rounded;
}

/** Explicit rates must be whole basis points in a sensible [0%, 100%] range. */
function assertRateBps(value: number): number {
  if (
    !Number.isFinite(value) ||
    !Number.isInteger(value) ||
    value < 0 ||
    value > 10_000
  ) {
    throw new RangeError(
      'fee calculator: rateBps must be a whole number of basis points between 0 and 10000',
    );
  }
  return value;
}

/**
 * Largest integer ≤ num/den, for non-negative BigInts. Kept local and
 * explicit so the rounding contract is obvious.
 */
function floorDiv(num: bigint, den: bigint): bigint {
  return num / den;
}

/**
 * Round a non-negative rational number of cents to the nearest cent, halves
 * up — the same rounding rule the fee calculator has always used.
 */
function roundHalfUp(num: bigint, den: bigint): bigint {
  return floorDiv(num * 2n + den, den * 2n);
}

/**
 * THE MARKETPLACE PLATFORM FEE, pure and exact.
 *
 *   item_i = that line's item subtotal (price × quantity), ZAR cents
 *   r_i    = that line's category rate, basis points
 *   r      = Σ(r_i × item_i) / Σ(item_i)        (value-weighted, exact)
 *   B      = Σ(item_i) + delivery
 *   raw    = r × min(B, R75,000) + 7% × max(B − R75,000, 0)
 *   fee    = 0 when B is 0, otherwise min(B, max(R10, round(raw)))
 *
 * IMPORTANT:
 *   - `r` is a rational. Do NOT round it to whole basis points first: this
 *     function carries the exact numerator/denominator through to the single
 *     final cents rounding step.
 *   - Delivery is in B but is not a weight: only item value determines the
 *     blended category rate. For a single line the formula is simply the
 *     category rate on item + delivery, then the 7% tail above R75,000.
 *   - If every item subtotal is zero (free items, or no item lines at all),
 *     the fallback is the standard 8% rate; the R10 floor still applies to a
 *     delivery-only base.
 *   - The R10 floor is applied once to the order total, never once per line.
 *   - Rates are validated, but amounts are clamped like the old calculator:
 *     negative/zero inputs produce zero and non-integer cents are rounded.
 *
 * All intermediate arithmetic is BigInt so the exact rational is not lost to
 * floating-point multiplication on large carts.
 */
export function marketplacePlatformFeeCents(
  lines: readonly MarketplaceFeeLine[],
  deliveryCents = 0,
): number {
  const normalizedLines = lines.map((line) => ({
    itemSubtotalCents: cents(line.itemSubtotalCents),
    rateBps: assertRateBps(line.rateBps),
  }));
  const delivery = cents(deliveryCents);

  let itemTotal = 0;
  let weightedBpsItemTotal = 0n;
  for (const line of normalizedLines) {
    itemTotal += line.itemSubtotalCents;
    weightedBpsItemTotal +=
      BigInt(line.rateBps) * BigInt(line.itemSubtotalCents);
  }

  const base = itemTotal + delivery;
  if (!Number.isSafeInteger(base)) {
    throw new RangeError('fee calculator: order base exceeds the safe cents range');
  }
  if (base === 0) return 0;

  const firstSlice = Math.min(base, HIGH_VALUE_THRESHOLD_CENTS);
  const excess = Math.max(0, base - HIGH_VALUE_THRESHOLD_CENTS);
  let rawRounded: bigint;
  if (itemTotal === 0) {
    // No item value to weight: use the standard 8% fallback. (The 7% tail
    // still applies above R75,000 — the fallback is 8%, above the tail rate.)
    rawRounded = roundHalfUp(
      BigInt(DEFAULT_PLATFORM_FEE_RATE_BPS) * BigInt(firstSlice) +
        BigInt(HIGH_VALUE_RATE_BPS) * BigInt(excess),
      10_000n,
    );
  } else {
    // exact raw cents =
    //   weightedBpsItemTotal*firstSlice / (itemTotal*10000)
    //   + HIGH_VALUE_RATE_BPS*excess*itemTotal / (itemTotal*10000)
    // The common denominator is itemTotal*10000 (itemTotal > 0).
    const denominator = BigInt(itemTotal) * 10_000n;
    const numerator =
      weightedBpsItemTotal * BigInt(firstSlice) +
      BigInt(HIGH_VALUE_RATE_BPS) * BigInt(excess) * BigInt(itemTotal);
    rawRounded = roundHalfUp(numerator, denominator);
  }

  const rounded = Number(rawRounded);
  return Math.min(base, Math.max(MIN_COMMISSION_CENTS, rounded));
}

export interface FeeBreakdown {
  listingPrice: number; // ZAR cents — item price × qty
  shippingCost: number; // ZAR cents — courier rate at checkout time (remitted to carrier)
  shippingHandlingCents: number; // legacy delivery margin (0 for new sales)
  commissionZar: number; // ZAR cents — SELLER-paid Platform Fee (auction only)
  processingFee: number; // ZAR cents — BUYER-paid Platform Fee
  buyerTotal: number; // ZAR cents — what the buyer pays
  sellerPayout: number; // ZAR cents — what the seller actually receives
}

@Injectable()
export class FeeCalculator {
  /**
   * Injectible entry point for the pure order-level calculation. Callers
   * that already hold a cart/order should use this instead of guessing one
   * rate for every line.
   */
  calculateMarketplaceFee(
    lines: readonly MarketplaceFeeLine[],
    deliveryCents = 0,
  ): number {
    return marketplacePlatformFeeCents(lines, deliveryCents);
  }

  /**
   * The two halves of an auction's flat 10% Platform Fee charge.
   *
   * buyerFee  — 5% of (hammer + delivery), floored at R10 (capped at the base).
   * sellerFee — 5% of the hammer price, deducted from the seller's payout.
   *
   * Auctions are deliberately NOT part of the category Marketplace card.
   */
  calculateAuctionFees(
    hammerZarCents: number,
    deliveryZarCents = 0,
  ): { buyerFee: number; sellerFee: number } {
    const hammer = Math.max(0, Math.round(hammerZarCents));
    const delivery = Math.max(0, Math.round(deliveryZarCents));
    if (hammer === 0) return { buyerFee: 0, sellerFee: 0 };

    const base = hammer + delivery;
    const rawBuyer = Math.round(base * AUCTION_SPLIT_RATE);
    const buyerFee =
      rawBuyer < MIN_COMMISSION_CENTS
        ? Math.min(MIN_COMMISSION_CENTS, base)
        : rawBuyer;
    const sellerFee = Math.round(hammer * AUCTION_SPLIT_RATE);
    return { buyerFee, sellerFee };
  }

  /**
   * Seller-facing estimate for ONE item, before delivery is known.
   *
   * This is only an estimate: the actual fee is calculated on the full order
   * base at checkout. `commissionZar` is the legacy field name; the buyer
   * pays it and the seller's ask is unchanged.
   */
  listPriceFromSellerAsk(
    sellerAskZarCents: number,
    rateBpsForCategory: number = DEFAULT_PLATFORM_FEE_RATE_BPS,
  ): {
    sellerAsk: number;
    commissionZar: number;
    listPrice: number;
  } {
    const sellerAsk = Math.max(0, Math.round(sellerAskZarCents));
    const commissionZar = marketplacePlatformFeeCents(
      [{ itemSubtotalCents: sellerAsk, rateBps: rateBpsForCategory }],
      0,
    );
    return {
      sellerAsk,
      commissionZar,
      // The seller's ask IS the listed price; the fee is added at checkout.
      listPrice: sellerAsk,
    };
  }

  /**
   * BUY NOW (or an accepted Marketplace offer) breakdown for one line.
   *
   * The caller must pass the resolved category rate in basis points as the
   * fifth argument. `listingPrice` is price × quantity; delivery is added to
   * the fee base but is never a category weight. The single line uses its
   * category rate through the R75,000 threshold and 7% above it.
   */
  breakdownBuyNow(
    sellerAskZarCents: number,
    shippingCostZarCents = 0,
    handlingFeeCents = 0,
    quantity = 1,
    rateBpsForCategory: number = DEFAULT_PLATFORM_FEE_RATE_BPS,
  ): FeeBreakdown {
    const qty = Math.max(1, Math.round(quantity));
    const item = Math.max(0, Math.round(sellerAskZarCents)) * qty;
    const shippingCost = Math.max(0, Math.round(shippingCostZarCents));
    const shippingHandlingCents = Math.max(0, Math.round(handlingFeeCents));
    const delivery = shippingCost + shippingHandlingCents;
    const processingFee = marketplacePlatformFeeCents(
      [{ itemSubtotalCents: item, rateBps: rateBpsForCategory }],
      delivery,
    );

    return {
      listingPrice: item,
      shippingCost,
      shippingHandlingCents,
      // The seller pays no commission on a Marketplace sale.
      commissionZar: 0,
      processingFee,
      buyerTotal: item + delivery + processingFee,
      sellerPayout: item,
    };
  }

  /**
   * AUCTION (and an offer accepted on an auction) — flat 10% split 5/5.
   * Category rates do not apply to auctions.
   */
  breakdownAuction(
    hammerZarCents: number,
    shippingCostZarCents = 0,
    handlingFeeCents = 0,
  ): FeeBreakdown {
    const hammer = Math.max(0, Math.round(hammerZarCents));
    const shippingCost = Math.max(0, Math.round(shippingCostZarCents));
    const shippingHandlingCents = Math.max(0, Math.round(handlingFeeCents));
    const delivery = shippingCost + shippingHandlingCents;
    const { buyerFee, sellerFee } = this.calculateAuctionFees(hammer, delivery);

    return {
      listingPrice: hammer,
      shippingCost,
      shippingHandlingCents,
      commissionZar: sellerFee,
      processingFee: buyerFee,
      buyerTotal: hammer + delivery + buyerFee,
      sellerPayout: Math.max(0, hammer - sellerFee),
    };
  }
}
