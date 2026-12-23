// ────────────────────────────────────────────────────────────────────
// ONE CATEGORY-WEIGHTED PLATFORM FEE FOR THE WHOLE CART, ALLOCATED BACK.
//
// Operator decision 2026-12 (category fee card): the Platform Fee is charged
// ONCE per order, on the aggregate base, with a blended category rate:
//
//   item_i = line listingPrice (price × quantity), ZAR cents
//   ship_i = line shippingCost + legacy shippingHandlingCents
//   rate_i = the line category's rate in basis points
//
//   r_mix = Σ(rate_i × item_i) / Σ(item_i)       (item-value weighted)
//   B     = Σ(item_i) + Σ(ship_i)
//   F     = FeeCalculator.marketplacePlatformFeeCents(...)
//           (r_mix on the first R75,000, 7% on the excess, ONE R10 floor)
//
// Delivery is in B but is not a category weight. A cart with a 7% firearm
// and 9% clothing is priced at the item-value-weighted blend, not at 9% on
// everything.
//
// WHY ALLOCATE AT ALL. A child Transaction still carries its own
// processingFee/buyerTotal because refunds, fee presentation and Zoho lines
// all read the Transaction row. So the child is rewritten to
// base_i + fee_i, and the Order snapshot is B + F.
//
// ALLOCATION IS RATE-AWARE. Each line's share is weighted by its own
// category-rate contribution — not merely by rand value — so a 9% line
// carries more of the fee than a 7% line of the same value. Delivery is
// apportioned across the item lines in proportion to item value before those
// weights are formed. The total is then distributed by largest remainder:
// deterministic, non-negative, exact to the cent, and Σ fee_i === F.
//
// PURE — no Nest, no Prisma. The caller passes the lines; the fee schedule
// lives in fee.calculator.ts.
// ────────────────────────────────────────────────────────────────────

import { marketplacePlatformFeeCents } from './fee.calculator';

export interface FeeBaseLine {
  /** Item subtotal for the line (unitPrice × quantity), ZAR cents. */
  listingPrice: number;
  /** Courier rate for the line (0 for siblings/non-courier), ZAR cents. */
  shippingCost: number;
  /** Legacy delivery margin — always 0 for sales after 2026-10-23. */
  shippingHandlingCents: number;
}

/**
 * A line entering the cart's ONE category-weighted Platform Fee.
 *
 * `rateBps` is the resolved TOP-LEVEL category rate from
 * `platformFeeRateBpsForCategorySlug`. It is required: there is no silently
 * applied default here.
 */
export interface MarketplaceOrderLine extends FeeBaseLine {
  rateBps: number;
}

export interface AllocatedFeeLine {
  base: number;
  fee: number;
  /** base + fee — what the child Transaction.buyerTotal becomes. */
  buyerTotal: number;
}

export interface OrderFeeAllocation {
  /** Σ line bases — the aggregate the category-weighted fee priced. */
  base: number;
  /** The ONE Platform Fee applied to the whole cart, ZAR cents. */
  processingFee: number;
  /** What the buyer pays: base + processingFee. */
  buyerTotal: number;
  lines: AllocatedFeeLine[];
}

/**
 * ONE seller's Marketplace Success Fee and its allocation across that
 * seller's own lines. Unlike the historical buyer-paid order fee, delivery is
 * not part of this base — the seller pays only on the goods subtotal.
 *
 * The total is priced once on the seller's combined item subtotal with the
 * value-weighted category rate, the R75,000 tail and ONE R10 floor. It is
 * then allocated to the child Transactions by each line's category-rate
 * contribution so their stored commissionZar rows add up exactly.
 */
export interface SellerSuccessFeeAllocation {
  successFee: number;
  /** Per-line shares in the same order as the input lines. */
  lines: number[];
}

export interface SellerSuccessFeeLine {
  listingPrice: number;
  rateBps: number;
}

export function allocateSellerSuccessFee(
  lines: readonly SellerSuccessFeeLine[],
): SellerSuccessFeeAllocation {
  lines.forEach((line, index) => {
    assertCents(line.listingPrice, 'listingPrice', index);
    marketplacePlatformFeeCents(
      [{ itemSubtotalCents: line.listingPrice, rateBps: line.rateBps }],
      0,
    );
  });
  const successFee = marketplacePlatformFeeCents(
    lines.map((line) => ({
      itemSubtotalCents: line.listingPrice,
      rateBps: line.rateBps,
    })),
    0,
  );
  if (successFee === 0) return { successFee, lines: lines.map(() => 0) };
  let weights = lines.map(
    (line) => BigInt(line.rateBps) * BigInt(line.listingPrice),
  );
  if (weights.every((weight) => weight === 0n)) {
    weights = lines.map((line) => BigInt(line.listingPrice));
  }
  return {
    successFee,
    lines: allocateWeightedFee(weights, successFee),
  };
}

function assertCents(value: number, label: string, line: number): void {
  if (!Number.isFinite(value) || !Number.isInteger(value) || value < 0) {
    throw new Error(
      `order-fee: ${label} on line ${line} must be a non-negative whole number of cents`,
    );
  }
  if (!Number.isSafeInteger(value)) {
    throw new Error(
      `order-fee: ${label} on line ${line} must be a safe whole number of cents`,
    );
  }
}

/** Σ(listingPrice + shippingCost + shippingHandling) across the cart. */
export function orderFeeBase(lines: readonly FeeBaseLine[]): number {
  return lines.reduce(
    (total, line, index) => {
      assertCents(line.listingPrice, 'listingPrice', index);
      assertCents(line.shippingCost, 'shippingCost', index);
      assertCents(line.shippingHandlingCents, 'shippingHandlingCents', index);
      return (
        total +
        line.listingPrice +
        line.shippingCost +
        line.shippingHandlingCents
      );
    },
    0,
  );
}

/**
 * Split `totalFee` across plain numeric weights (the original helper).
 *
 * Largest-remainder method: floor each proportional share, then give the
 * leftover cents to the largest fractional remainders (lower index wins a
 * tie). Kept for callers/tests that do not have category weights. New cart
 * pricing uses `allocateOrderFee`, which uses the exact BigInt equivalent.
 */
export function allocateFee(
  bases: readonly number[],
  totalFee: number,
): number[] {
  if (!Number.isInteger(totalFee) || totalFee < 0) {
    throw new Error('order-fee: totalFee must be a non-negative whole number of cents');
  }
  bases.forEach((base, index) => assertCents(base, 'base', index));
  if (bases.length === 0) {
    if (totalFee !== 0) {
      throw new Error('order-fee: cannot allocate a fee across zero lines');
    }
    return [];
  }

  const base = bases.reduce((sum, value) => sum + value, 0);
  if (base === 0) {
    // A free cart cannot carry a fee; the floor is capped at the base upstream,
    // so this only fires defensively. Give line 0 the whole (zero) fee.
    if (totalFee !== 0) {
      throw new Error('order-fee: cannot allocate a fee across a zero-value cart');
    }
    return bases.map(() => 0);
  }

  const fees = bases.map((value) => Math.floor((totalFee * value) / base));
  const allocated = fees.reduce((sum, value) => sum + value, 0);
  let leftover = totalFee - allocated;

  const remainders = bases.map((value, index) => ({
    index,
    remainder: (totalFee * value) % base,
  }));
  remainders.sort(
    (a, b) => b.remainder - a.remainder || a.index - b.index,
  );
  for (const entry of remainders) {
    if (leftover <= 0) break;
    fees[entry.index] += 1;
    leftover -= 1;
  }

  const total = fees.reduce((sum, value) => sum + value, 0);
  if (total !== totalFee) {
    throw new Error(
      `order-fee: allocation lost cents (allocated ${total}, expected ${totalFee})`,
    );
  }
  return fees;
}

/**
 * Exact largest-remainder allocation across BigInt weights.
 *
 * Each line gets floor(totalFee × weight_i / Σweights). The leftover cents
 * go one each to the largest remainders, ties to the lower line index.
 * Empty/zero-weight carts can only carry a zero fee (the fee formula caps a
 * floor at the base and returns zero for base zero).
 */
function allocateWeightedFee(
  weights: readonly bigint[],
  totalFee: number,
): number[] {
  if (!Number.isInteger(totalFee) || totalFee < 0) {
    throw new Error('order-fee: totalFee must be a non-negative whole number of cents');
  }
  weights.forEach((weight, index) => {
    if (weight < 0n) {
      throw new Error(`order-fee: weight on line ${index} cannot be negative`);
    }
  });
  if (weights.length === 0) {
    if (totalFee !== 0) {
      throw new Error('order-fee: cannot allocate a fee across zero lines');
    }
    return [];
  }

  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0n);
  if (totalWeight === 0n) {
    if (totalFee !== 0) {
      throw new Error('order-fee: cannot allocate a fee across a zero-weight cart');
    }
    return weights.map(() => 0);
  }

  const shares = weights.map((weight, index) => {
    const numerator = BigInt(totalFee) * weight;
    return {
      index,
      floor: Number(numerator / totalWeight),
      remainder: numerator % totalWeight,
    };
  });
  let leftover =
    totalFee - shares.reduce((sum, share) => sum + share.floor, 0);
  if (leftover < 0 || leftover > weights.length) {
    throw new Error('order-fee: weighted allocation produced an impossible remainder');
  }
  const byRemainder = [...shares].sort((a, b) => {
    if (a.remainder > b.remainder) return -1;
    if (a.remainder < b.remainder) return 1;
    return a.index - b.index;
  });
  for (const share of byRemainder) {
    if (leftover === 0) break;
    share.floor += 1;
    leftover -= 1;
  }

  const fees = shares.map((share) => share.floor);
  const total = fees.reduce((sum, value) => sum + value, 0);
  if (total !== totalFee) {
    throw new Error(
      `order-fee: weighted allocation lost cents (allocated ${total}, expected ${totalFee})`,
    );
  }
  return fees;
}

/**
 * THE FULL CATEGORY-WEIGHTED ORDER ALLOCATION.
 *
 * 1. Price the ONE Platform Fee with `marketplacePlatformFeeCents` (exact
 *    weighted category rate, R75,000 tail, one R10 order floor).
 * 2. Build each line's pre-tail fee weight:
 *
 *      item_i × rate_i + (delivery apportioned to i) × r_mix
 *
 *    where delivery is apportioned in proportion to item value. With
 *    I=Σitem_i and S=Σship_i:
 *
 *      weight_i × I² × 10000
 *        = rate_i × item_i × I² + (Σ rate_j×item_j) × S × item_i
 *
 *    This is exact integer arithmetic (BigInt) — no rounded intermediate
 *    blended rate. Its sum is the unfloored, pre-tail fee. If every item is
 *    free (I=0), delivery is split across lines by their line base instead.
 * 3. Distribute the final order fee (after its tail adjustment, rounding and
 *    floor) in proportion to those weights. Every child's fee is therefore
 *    its category-weighted share and the children sum exactly to F.
 *
 * NOTE: The R10 floor and high-value-tail reduction are order-level, then
 * distributed proportionally across the weights. Do not call the single-line
 * per-category calculation separately to build child fees: that would apply
 * the floor more than once.
 */
export function allocateOrderFee(
  lines: readonly MarketplaceOrderLine[],
): OrderFeeAllocation {
  lines.forEach((line, index) => {
    assertCents(line.listingPrice, 'listingPrice', index);
    assertCents(line.shippingCost, 'shippingCost', index);
    assertCents(line.shippingHandlingCents, 'shippingHandlingCents', index);
    // Validate basis points through the schedule function too. It also
    // catches non-integers/out-of-range rates before BigInt conversion below.
    marketplacePlatformFeeCents(
      [{ itemSubtotalCents: line.listingPrice, rateBps: line.rateBps }],
      0,
    );
  });

  const bases = lines.map(
    (line) => line.listingPrice + line.shippingCost + line.shippingHandlingCents,
  );
  const base = bases.reduce((sum, value) => sum + value, 0);
  if (!Number.isSafeInteger(base)) {
    throw new Error('order-fee: order base exceeds the safe integer range');
  }
  if (base === 0) {
    return {
      base: 0,
      processingFee: 0,
      buyerTotal: 0,
      lines: lines.map(() => ({ base: 0, fee: 0, buyerTotal: 0 })),
    };
  }

  const itemTotal = lines.reduce((sum, line) => sum + line.listingPrice, 0);
  const deliveryTotal = lines.reduce(
    (sum, line) => sum + line.shippingCost + line.shippingHandlingCents,
    0,
  );
  const processingFee = marketplacePlatformFeeCents(
    lines.map((line) => ({
      itemSubtotalCents: line.listingPrice,
      rateBps: line.rateBps,
    })),
    deliveryTotal,
  );

  let weights: bigint[];
  if (itemTotal === 0) {
    // All item subtotals are zero: fall back to the line base (delivery)
    // split. The standard 8% fallback was already used by the fee formula.
    weights = lines.map((line) =>
      BigInt(line.shippingCost + line.shippingHandlingCents),
    );
  } else {
    const itemTotalBig = BigInt(itemTotal);
    const deliveryTotalBig = BigInt(deliveryTotal);
    const weightedRate = lines.reduce(
      (sum, line) =>
        sum + BigInt(line.rateBps) * BigInt(line.listingPrice),
      0n,
    );
    const itemTotalSquared = itemTotalBig * itemTotalBig;
    weights = lines.map((line) => {
      const item = BigInt(line.listingPrice);
      return (
        BigInt(line.rateBps) * item * itemTotalSquared +
        weightedRate * deliveryTotalBig * item
      );
    });
  }
  // Explicit zero-rate lines are not part of the live card, but a floor can
  // still create a positive order fee. If no category-rate weight exists,
  // fall back to line base so the (capped) floor can never strand cents.
  if (weights.every((weight) => weight === 0n)) {
    weights = bases.map((lineBase) => BigInt(lineBase));
  }

  const fees = allocateWeightedFee(weights, processingFee);
  return {
    base,
    processingFee,
    buyerTotal: base + processingFee,
    lines: bases.map((lineBase, index) => ({
      base: lineBase,
      fee: fees[index],
      buyerTotal: lineBase + fees[index],
    })),
  };
}
