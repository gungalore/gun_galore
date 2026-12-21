/**
 * THE MARKETPLACE PLATFORM FEE — the browser's copy of the money rules.
 *
 * The seller asks for a price and receives it in full. The buyer pays ONE
 * Platform Fee on (item subtotal + delivery). The rate comes from the listing's
 * TOP-LEVEL category; every child inherits its root rate.
 *
 * ⚠️ `backend/src/payments/fee.calculator.ts` charges the money. This module
 * draws the preview before the buyer commits. Keep the two schedules and the
 * arithmetic in step: `scripts/fee-sync.cjs` rejects a build whose constants
 * disagree, and platform-fee.spec.ts pins the calculated rand figures.
 *
 * The 2026-12 rate card is 7% / 8% / 9% by category, with the category rate on
 * the first R75,000 of the order base and 7% on the excess. ONE R10 minimum is
 * applied to the whole order. Auctions keep their separate flat 5% / 5% split.
 */

/** Marketplace rate by ROOT category slug, in integer basis points. */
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

/** Standard rate for an unknown/new root and for an all-free-items cart. */
export const DEFAULT_PLATFORM_FEE_RATE_BPS = 800;

/** Floor on the fee, applied ONCE per order and never above its base. */
export const MIN_PLATFORM_FEE_CENTS = 1_000;

/** The high-value tail: category rate first, then 7% above R75,000. */
export const HIGH_VALUE_THRESHOLD_CENTS = 7_500_000;
export const HIGH_VALUE_RATE_BPS = 700;

/** Auctions carry ONE flat 10% Platform Fee, split evenly: 5% buyer / 5% seller. */
export const AUCTION_SPLIT_RATE = 0.05;

export interface MarketplaceFeeLine {
  /** Seller's price (or accepted offer price) × quantity, before delivery. */
  itemSubtotalCents: number;
  /** Resolved category rate. */
  rateBps: number;
}

/** Resolve the Marketplace rate from a root or `root--child` category slug. */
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

const ZERO = BigInt(0);
const TWO = BigInt(2);
const TEN_THOUSAND = BigInt(10_000);

function cents(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.max(0, Math.round(value));
  if (!Number.isSafeInteger(rounded)) {
    throw new RangeError('fee calculator: amount must be a safe number of cents');
  }
  return rounded;
}

function assertRateBps(value: number): number {
  if (!Number.isFinite(value) || !Number.isInteger(value) || value < 0 || value > 10_000) {
    throw new RangeError(
      'fee calculator: rateBps must be a whole number of basis points between 0 and 10000',
    );
  }
  return value;
}

function roundHalfUp(num: bigint, den: bigint): bigint {
  return (num * TWO + den) / (den * TWO);
}

/**
 * THE MARKETPLACE PLATFORM FEE.
 *
 *   item_i = line item subtotal (price × quantity), ZAR cents
 *   r_i    = that line's category rate, basis points
 *   r      = Σ(r_i × item_i) / Σ(item_i)   (value-weighted; delivery excluded)
 *   B      = Σ(item_i) + delivery
 *   raw    = r × min(B, R75,000) + 7% × max(B − R75,000, 0)
 *   fee    = 0 when B is 0, else min(B, max(R10, round(raw)))
 *
 * `r` stays an exact rational through to the final half-up cent rounding —
 * never round the blended rate first. Delivery is in the base but is not a
 * category weight. If every item is free, the fallback is the standard 8%.
 */
export function marketplacePlatformFeeCents(
  lines: readonly MarketplaceFeeLine[],
  deliveryCents = 0,
): number {
  const normalized = lines.map((line) => ({
    itemSubtotalCents: cents(line.itemSubtotalCents),
    rateBps: assertRateBps(line.rateBps),
  }));
  const delivery = cents(deliveryCents);

  let itemTotal = 0;
  let weightedBpsItemTotal = ZERO;
  for (const line of normalized) {
    itemTotal += line.itemSubtotalCents;
    weightedBpsItemTotal +=
      BigInt(line.rateBps) * BigInt(line.itemSubtotalCents);
  }

  const base = itemTotal + delivery;
  if (base === 0) return 0;

  const firstSlice = Math.min(base, HIGH_VALUE_THRESHOLD_CENTS);
  const excess = Math.max(0, base - HIGH_VALUE_THRESHOLD_CENTS);
  let rawRounded: bigint;
  if (itemTotal === 0) {
    rawRounded = roundHalfUp(
      BigInt(DEFAULT_PLATFORM_FEE_RATE_BPS) * BigInt(firstSlice) +
        BigInt(HIGH_VALUE_RATE_BPS) * BigInt(excess),
      TEN_THOUSAND,
    );
  } else {
    const denominator = BigInt(itemTotal) * TEN_THOUSAND;
    const numerator =
      weightedBpsItemTotal * BigInt(firstSlice) +
      BigInt(HIGH_VALUE_RATE_BPS) * BigInt(excess) * BigInt(itemTotal);
    rawRounded = roundHalfUp(numerator, denominator);
  }

  return Math.min(base, Math.max(MIN_PLATFORM_FEE_CENTS, Number(rawRounded)));
}

/** Convenience for one category-rated line (a single checkout/offer/sell preview). */
export function categoryMarketplaceFeeCents(
  itemSubtotalCents: number,
  categorySlug: string | null | undefined,
  deliveryCents = 0,
): number {
  return marketplacePlatformFeeCents(
    [
      {
        itemSubtotalCents,
        rateBps: platformFeeRateBpsForCategorySlug(categorySlug),
      },
    ],
    deliveryCents,
  );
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

/**
 * Single-line preview for either sale type. Auction ignores `categorySlug`;
 * Marketplace must pass the listing's category slug for an accurate preview.
 */
export function platformFeeForCents(
  baseZarCents: number,
  isAuction: boolean,
  categorySlug?: string | null,
): number {
  return isAuction
    ? auctionBuyerFeeCents(baseZarCents)
    : categoryMarketplaceFeeCents(baseZarCents, categorySlug);
}

/** Effective Marketplace rate on an item alone (before delivery is known). */
export function platformFeePctOfItem(
  priceCents: number,
  categorySlug?: string | null,
): number {
  if (!priceCents || priceCents <= 0) return 0;
  return (
    (categoryMarketplaceFeeCents(priceCents, categorySlug) / priceCents) * 100
  );
}

/** Marketplace seller receives their full ask. */
export function buyNowPayoutCents(sellerAskCents: number): number {
  return Math.max(0, Math.round(sellerAskCents));
}

/** Auction seller receives the hammer less their 5% share. */
export function auctionPayoutCents(hammerCents: number): number {
  const hammer = Math.max(0, Math.round(hammerCents));
  return Math.max(0, hammer - Math.round(hammer * AUCTION_SPLIT_RATE));
}
