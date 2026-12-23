import {
  MarketplaceOrderLine,
  allocateFee,
  allocateOrderFee,
  allocateSellerSuccessFee,
  orderFeeBase,
} from './order-fee';

const R = (rands: number) => Math.round(rands * 100);

/**
 * ONE CATEGORY-WEIGHTED PLATFORM FEE FOR THE CART.
 *
 * These tests pin the cart contract: one floor per order, blended by item
 * value with exact rational arithmetic, 7% on the portion above R75,000,
 * rate-aware shares for child transactions, and an exact integer-cent sum.
 */

const line = (
  listingPrice: number,
  rateBps: number,
  shippingCost = 0,
  shippingHandlingCents = 0,
): MarketplaceOrderLine => ({
  listingPrice,
  rateBps,
  shippingCost,
  shippingHandlingCents,
});

describe('allocateSellerSuccessFee — item-only, once per seller', () => {
  it('prices the item subtotal only and allocates the fee by category contribution', () => {
    const result = allocateSellerSuccessFee([
      { listingPrice: R(300), rateBps: 700 }, // camping 7%
      { listingPrice: R(1_800), rateBps: 800 }, // clothing 8%
    ]);
    expect(result.successFee).toBe(R(21) + R(144));
    expect(result.lines).toEqual([R(21), R(144)]);
    expect(result.lines.reduce((a, b) => a + b, 0)).toBe(result.successFee);
  });

  it('uses one R10 minimum for a seller basket rather than one per line', () => {
    const result = allocateSellerSuccessFee([
      { listingPrice: R(50), rateBps: 800 },
      { listingPrice: R(50), rateBps: 900 },
    ]);
    expect(result.successFee).toBe(R(10));
    expect(result.lines.reduce((a, b) => a + b, 0)).toBe(R(10));
  });

  it('is zero on a zero item subtotal and never uses delivery as a base', () => {
    expect(allocateSellerSuccessFee([])).toEqual({ successFee: 0, lines: [] });
    expect(
      allocateSellerSuccessFee([{ listingPrice: 0, rateBps: 800 }]),
    ).toEqual({ successFee: 0, lines: [0] });
  });
});

describe('orderFeeBase', () => {
  it('sums item + shipping + legacy handling', () => {
    expect(
      orderFeeBase([
        { listingPrice: 10_000, shippingCost: 5_000, shippingHandlingCents: 0 },
        { listingPrice: 20_000, shippingCost: 0, shippingHandlingCents: 1_500 },
      ]),
    ).toBe(36_500);
  });
});

describe('allocateFee — largest remainder, exact (low-level numeric helper)', () => {
  it('splits proportionally to the bases', () => {
    expect(allocateFee([1_000, 2_000], 300)).toEqual([100, 200]);
  });

  it('sums to the total when the split is not exact', () => {
    // 10 cents over three equal bases: 3.33 each → [4,3,3] (lower index wins).
    const fees = allocateFee([1, 1, 1], 10);
    expect(fees).toEqual([4, 3, 3]);
    expect(fees.reduce((a, b) => a + b, 0)).toBe(10);
  });

  it('breaks a fractional tie by line index, deterministically', () => {
    expect(allocateFee([1, 1, 1], 2)).toEqual([1, 1, 0]);
    expect(allocateFee([1, 1, 1], 1)).toEqual([1, 0, 0]);
  });

  it('never allocates a negative fee', () => {
    expect(allocateFee([5_000, 1, 1], 7)).toEqual([7, 0, 0]);
  });

  it('is zero for a zero-value cart', () => {
    expect(allocateFee([0, 0], 0)).toEqual([0, 0]);
    expect(allocateFee([], 0)).toEqual([]);
  });

  it('refuses to lose cents on a zero-value cart with a fee', () => {
    expect(() => allocateFee([0, 0], 10)).toThrow(/zero-value/i);
  });
});

describe('allocateOrderFee — category-weighted shares', () => {
  it('prices the whole cart ONCE at the standard 8% and splits equally by value', () => {
    const allocation = allocateOrderFee([
      line(R(100), 800),
      line(R(100), 800),
    ]);

    // Base R200 → 8% = R16, split R8 / R8 = 800c each.
    expect(allocation.base).toBe(R(200));
    expect(allocation.processingFee).toBe(R(16));
    expect(allocation.buyerTotal).toBe(R(216));
    expect(allocation.lines).toEqual([
      { base: R(100), fee: 800, buyerTotal: R(108) },
      { base: R(100), fee: 800, buyerTotal: R(108) },
    ]);
  });

  it('weights mixed-category lines by category-rate contribution, not just value', () => {
    // R100 at 7% = R7; R200 at 9% = R18; total R25 ⇒ [700c, 1800c].
    const allocation = allocateOrderFee([
      line(R(100), 700),
      line(R(200), 900),
    ]);
    expect(allocation.processingFee).toBe(R(25));
    expect(allocation.lines.map((l) => l.fee)).toEqual([700, 1800]);
    expect(allocation.lines.reduce((sum, l) => sum + l.fee, 0)).toBe(
      allocation.processingFee,
    );
  });

  it('apportions delivery by item value before weighting the lines', () => {
    // R100@7% + R200@9%, with R30 delivery on the first line only.
    // Item-value delivery shares: R10 / R20. Blended rate = 8 1/3%.
    // Raw fee R27.50 (2750c): line1 R7 + R0.8333 = 783.333c,
    // line2 R18 + R1.6667 = 1966.667c. Largest remainder → 783c / 1967c.
    const allocation = allocateOrderFee([
      line(R(100), 700, R(30)),
      line(R(200), 900),
    ]);
    expect(allocation.base).toBe(R(330));
    expect(allocation.processingFee).toBe(2_750);
    expect(allocation.lines).toEqual([
      { base: R(130), fee: 783, buyerTotal: 13_783 },
      { base: R(200), fee: 1_967, buyerTotal: 21_967 },
    ]);
    expect(allocation.lines.reduce((sum, l) => sum + l.fee, 0)).toBe(2_750);
    expect(allocation.lines.reduce((sum, l) => sum + l.buyerTotal, 0)).toBe(
      allocation.buyerTotal,
    );
  });

  it('applies the R10 floor ONCE, then shares it by category-rate weights', () => {
    // R20@7% + R20@9%: raw is R3.20 → one R10 floor. Weight ratio 7:9:
    // 437.5c / 562.5c; largest-remainder tie gives the odd cent to line 0.
    const allocation = allocateOrderFee([
      line(R(20), 700),
      line(R(20), 900),
    ]);
    expect(allocation.processingFee).toBe(1_000);
    expect(allocation.lines.map((l) => l.fee)).toEqual([438, 562]);
    expect(allocation.lines.reduce((sum, l) => sum + l.fee, 0)).toBe(1_000);
  });

  it('charges 9% to R75k of an order and 7% to the excess, once for the order', () => {
    // R50k + R50k both at 9%, no delivery:
    // R75k×9% = R6,750 plus R25k×7% = R1,750 → R8,500 total, split evenly.
    const allocation = allocateOrderFee([
      line(R(50_000), 900),
      line(R(50_000), 900),
    ]);
    expect(allocation.base).toBe(R(100_000));
    expect(allocation.processingFee).toBe(R(8_500));
    expect(allocation.lines).toEqual([
      { base: R(50_000), fee: 425_000, buyerTotal: R(54_250) },
      { base: R(50_000), fee: 425_000, buyerTotal: R(54_250) },
    ]);
    expect(allocation.buyerTotal).toBe(R(108_500));
  });

  it('uses the 8% fallback and the line delivery when every item is free', () => {
    const allocation = allocateOrderFee([
      line(0, 700, R(200)),
      line(0, 900),
    ]);
    // Free-item fallback 8% of R200 = R16; all weight is the delivery line.
    expect(allocation.base).toBe(R(200));
    expect(allocation.processingFee).toBe(R(16));
    expect(allocation.lines.map((l) => l.fee)).toEqual([1_600, 0]);
    expect(allocation.buyerTotal).toBe(R(216));
  });

  it('can still allocate the floor if every explicit rate is zero', () => {
    const allocation = allocateOrderFee([line(R(20), 0), line(R(20), 0)]);
    expect(allocation.processingFee).toBe(1_000);
    expect(allocation.lines.map((l) => l.fee)).toEqual([500, 500]);
    expect(allocation.lines.reduce((sum, l) => sum + l.fee, 0)).toBe(1_000);
  });

  it('rounds once at the order level and still assigns every cent exactly', () => {
    // R100@7% + R200@9% + R100 delivery = R33.33 (3333c after rounding).
    // Weights: line1 7.8333%, line2 16.6667% (as above with R100 delivery).
    const allocation = allocateOrderFee([
      line(R(100), 700, R(100)),
      line(R(200), 900),
    ]);
    expect(allocation.processingFee).toBe(3_333);
    expect(allocation.lines.reduce((sum, l) => sum + l.fee, 0)).toBe(3_333);
    expect(allocation.lines.every((l) => l.fee >= 0)).toBe(true);
  });

  it('handles an empty order as all zeroes', () => {
    expect(allocateOrderFee([])).toEqual({
      base: 0,
      processingFee: 0,
      buyerTotal: 0,
      lines: [],
    });
  });

  it('reprices correctly when a line is removed (the caller passes the survivors)', () => {
    // Survivor is R200@9% alone → R18. The removed line's fee is not retained.
    const afterRemoval = allocateOrderFee([line(R(200), 900)]);
    expect(afterRemoval.processingFee).toBe(R(18));
    expect(afterRemoval.lines).toEqual([
      { base: R(200), fee: R(18), buyerTotal: R(218) },
    ]);
  });

  it('rejects negative amounts and invalid rates instead of allocating silently wrong money', () => {
    expect(() => allocateOrderFee([line(-100, 800)])).toThrow(/listingPrice/);
    expect(() => allocateOrderFee([line(R(100), 7.5)])).toThrow(/rateBps/);
  });
});
