/**
 * THE MARKETPLACE SUCCESS FEE — the browser's copy of the money rules.
 *
 * A seller lists for free and receives the item subtotal less ONE Success Fee
 * when the item sells. The fee is calculated on the item subtotal only, never
 * on delivery, and is deducted from the seller's payout. It is charged once
 * per seller per order. Auction fees are a separate, unchanged 5% / 5% split.
 *
 * ⚠️ `backend/src/payments/fee.calculator.ts` charges the money. This module
 * only draws estimates before the sale. Keep the category card and arithmetic
 * in step: `scripts/fee-sync.cjs` rejects a build whose constants disagree,
 * and `platform-fee.spec.ts` pins the calculated rand figures.
 */

/**
 * Seller Success Fee card by category slug, in basis points.
 *
 * A key applies to that category and its descendants unless a longer, more
 * specific key matches. This mirrors backend SUCCESS_FEE_RATE_BPS exactly.
 */
export const SUCCESS_FEE_RATE_BPS = {
  // 9%
  'air-rifles': 900,
  'cleaning-equipment': 900,
  hunting: 900,
  'optics--drones': 900,
  'optics--gps-and-comms': 900,
  'optics--handgun-scopes': 900,
  'optics--magnifiers-and-prism-scopes': 900,
  'optics--night-vision': 900,
  'optics--spotting-scopes': 900,
  'optics--thermal-imaging': 900,
  'self-defence': 900,
  // 8%
  'archery-bowhunting': 800,
  'firearms--bespoke-rifles': 800,
  'firearms--combination-guns-and-drillings': 800,
  'firearms--lever-action-rifles': 800,
  'firearms--over-and-under-shotguns': 800,
  'firearms--single-shot-rifles-and-shotguns': 800,
  fishing: 800,
  'gun-smithing-parts': 800,
  knives: 800,
  'optics--binoculars': 800,
  'optics--optical-cleaning-equipment': 800,
  'optics--optical-tripods-and-window-mounts': 800,
  'optics--rangefinder-binoculars': 800,
  'optics--rangefinders': 800,
  'optics--rangefinding-rifle-scopes': 800,
  'optics--red-dots-reflex-and-holographic-sights': 800,
  'optics--trail-cameras': 800,
  'outdoor-clothing-footwear': 800,
  paintball: 800,
  'replicas-and-display-props': 800,
  // 7%
  'border-war-collection': 700,
  'camping-outdoor': 700,
  'firearms--centerfire-rifles': 700,
  'firearms--double-rifles': 700,
  'firearms--pistol-calibre-carbines-pcc': 700,
  'firearms--pistols': 700,
  'firearms--pump-action-shotguns': 700,
  'firearms--revolvers': 700,
  'firearms--rimfire-rifles': 700,
  'firearms--semi-automatic-rifles': 700,
  'firearms--semi-automatic-shotguns': 700,
  'firearms--side-by-side-shotguns': 700,
  'military-collectibles': 700,
  'optics--air-rifle-scopes': 700,
  'optics--lens-covers-sunshades-and-throw-levers': 700,
  'optics--optical-accessories': 700,
  'optics--rifle-scopes': 700,
  'optics--rimfire-rifle-scopes': 700,
  'optics--scope-mounts': 700,
  overlanding: 700,
  'reloading-components': 700,
  'reloading-equipment': 700,
  'shooting-accessories': 700,
} as const satisfies Readonly<Record<string, number>>;

export type SuccessFeeCategorySlug = keyof typeof SUCCESS_FEE_RATE_BPS;

/** Legacy name retained only for constants that still import it. */
export const PLATFORM_FEE_RATE_BPS = SUCCESS_FEE_RATE_BPS;
export const DEFAULT_PLATFORM_FEE_RATE_BPS = 800;

/** Floor on the Success Fee, applied once per seller per order. */
export const MIN_PLATFORM_FEE_CENTS = 1_000;

/** The high-value tail: category rate first, then 7% above R75,000. */
export const HIGH_VALUE_THRESHOLD_CENTS = 7_500_000;
export const HIGH_VALUE_RATE_BPS = 700;

/** Delivery margin reintroduced by the operator on 2026-12-23. */
export const SHIPPING_HANDLING_RATE = 0.1;

/** Auctions carry ONE flat 10% Platform Fee, split evenly: 5% buyer / 5% seller. */
export const AUCTION_SPLIT_RATE = 0.05;

export interface MarketplaceFeeLine {
  /** Seller's price (or accepted offer price) × quantity, before delivery. */
  itemSubtotalCents: number;
  /** Resolved category rate. */
  rateBps: number;
}

/**
 * Resolve the Success Fee rate from the most-specific matching category slug.
 * A leaf inherits a parent rate; an unmapped slug throws, exactly like the
 * backend, rather than silently showing the seller an invented rate.
 */
export function successFeeRateBpsForCategorySlug(
  categorySlug: string | null | undefined,
): number {
  let current = categorySlug?.trim().toLowerCase() ?? '';
  if (!current) {
    throw new Error('Success Fee rate: a listing category is required');
  }
  const rates: Readonly<Record<string, number>> = SUCCESS_FEE_RATE_BPS;
  while (current) {
    if (Object.prototype.hasOwnProperty.call(rates, current)) {
      return rates[current];
    }
    const separator = current.lastIndexOf('--');
    current = separator === -1 ? '' : current.slice(0, separator);
  }
  throw new Error(
    `Success Fee rate: no rate card entry for listing category "${categorySlug}"`,
  );
}

/** @deprecated Use successFeeRateBpsForCategorySlug. */
export const platformFeeRateBpsForCategorySlug =
  successFeeRateBpsForCategorySlug;

const ZERO = BigInt(0);
const TWO = BigInt(2);
const TEN_THOUSAND = BigInt(10_000);

function cents(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.max(0, Math.round(value));
  if (!Number.isSafeInteger(rounded)) {
    throw new RangeError('Success Fee calculator: amount must be a safe number of cents');
  }
  return rounded;
}

function assertRateBps(value: number): number {
  if (!Number.isFinite(value) || !Number.isInteger(value) || value < 0 || value > 10_000) {
    throw new RangeError(
      'rateBps must be a whole number of basis points between 0 and 10000',
    );
  }
  return value;
}

function roundHalfUp(num: bigint, den: bigint): bigint {
  return (num * TWO + den) / (den * TWO);
}

/**
 * THE MARKETPLACE SUCCESS FEE — charged to the seller on the item subtotal
 * only. Delivery is never part of this fee base.
 *
 *   item_i = line item subtotal (price × quantity), ZAR cents
 *   r_i    = that line's category rate, basis points
 *   r      = Σ(r_i × item_i) / Σ(item_i)   (value-weighted)
 *   raw    = r × min(itemTotal, R75,000) + 7% × max(itemTotal − R75,000, 0)
 *   fee    = 0 when itemTotal is 0, else min(itemTotal, max(R10, round(raw)))
 */
export function marketplaceSuccessFeeCents(
  lines: readonly MarketplaceFeeLine[],
): number {
  const normalized = lines.map((line) => ({
    itemSubtotalCents: cents(line.itemSubtotalCents),
    rateBps: assertRateBps(line.rateBps),
  }));

  let itemTotal = 0;
  let weightedBpsItemTotal = ZERO;
  for (const line of normalized) {
    itemTotal += line.itemSubtotalCents;
    weightedBpsItemTotal +=
      BigInt(line.rateBps) * BigInt(line.itemSubtotalCents);
  }
  if (itemTotal <= 0) return 0;

  const firstSlice = Math.min(itemTotal, HIGH_VALUE_THRESHOLD_CENTS);
  const excess = Math.max(0, itemTotal - HIGH_VALUE_THRESHOLD_CENTS);
  const denominator = BigInt(itemTotal) * TEN_THOUSAND;
  const numerator =
    weightedBpsItemTotal * BigInt(firstSlice) +
    BigInt(HIGH_VALUE_RATE_BPS) * BigInt(excess) * BigInt(itemTotal);
  const rounded = Number(roundHalfUp(numerator, denominator));

  return Math.min(itemTotal, Math.max(MIN_PLATFORM_FEE_CENTS, rounded));
}

/** Legacy alias — always item-only. Do not pass delivery into the new model. */
export function marketplacePlatformFeeCents(
  lines: readonly MarketplaceFeeLine[],
): number {
  return marketplaceSuccessFeeCents(lines);
}

/** Success Fee for one item subtotal in one category. */
export function categorySuccessFeeCents(
  itemSubtotalCents: number,
  categorySlug: string,
): number {
  return marketplaceSuccessFeeCents([
    {
      itemSubtotalCents,
      rateBps: successFeeRateBpsForCategorySlug(categorySlug),
    },
  ]);
}

/** @deprecated Use categorySuccessFeeCents. */
export const categoryMarketplaceFeeCents = categorySuccessFeeCents;

/** The delivery margin in cents — for mirrors/tests; quotes include it. */
export function shippingHandlingCentsFor(carrierRateCents: number): number {
  return Math.max(
    0,
    Math.round(Math.max(0, carrierRateCents) * SHIPPING_HANDLING_RATE),
  );
}

/** The all-in delivery price shown to the buyer. */
export function displayShippingCents(carrierRateCents: number): number {
  const rate = Math.max(0, Math.round(carrierRateCents));
  return rate + shippingHandlingCentsFor(rate);
}

/** The buyer's 5% share of an auction's platform charge, floored at R10. */
export function auctionBuyerFeeCents(baseZarCents: number): number {
  const base = Math.max(0, Math.round(baseZarCents));
  if (base === 0) return 0;
  const raw = Math.round(base * AUCTION_SPLIT_RATE);
  return raw < MIN_PLATFORM_FEE_CENTS
    ? Math.min(MIN_PLATFORM_FEE_CENTS, base)
    : raw;
}

/** Effective Success Fee rate on an item, before any R10 floor rounding. */
export function successFeePctOfItem(
  priceCents: number,
  categorySlug: string,
): number {
  if (!priceCents || priceCents <= 0) return 0;
  return (
    (categorySuccessFeeCents(priceCents, categorySlug) / priceCents) * 100
  );
}

/** Marketplace seller receives their ask less the Success Fee. */
export function buyNowPayoutCents(
  sellerAskCents: number,
  categorySlug: string,
): number {
  const ask = Math.max(0, Math.round(sellerAskCents));
  return Math.max(0, ask - categorySuccessFeeCents(ask, categorySlug));
}

/** Auction seller receives the hammer less their 5% share. */
export function auctionPayoutCents(hammerCents: number): number {
  const hammer = Math.max(0, Math.round(hammerCents));
  return Math.max(0, hammer - Math.round(hammer * AUCTION_SPLIT_RATE));
}
