import { describe, expect, it } from 'vitest';
import {
  cartItemsSubtotalCents,
  cartLineSubtotalCents,
  cartTotalsAfterRemoval,
  cartTotalsForItems,
  wholeCents,
} from './cart-totals';
import { categoryMarketplaceFeeCents } from './platform-fee';

// The Platform Fee is charged ONCE on the whole cart: category rates are
// weighted by item value, delivery enters the base (not the weighting), the
// R75,000 tail applies to the aggregate base, and the R10 floor applies once.
const line = (price: number, categorySlug: string, quantity = 1) => ({
  price,
  quantity,
  categorySlug,
});

describe('cart line + subtotal arithmetic', () => {
  it('multiplies unit price by quantity', () => {
    expect(cartLineSubtotalCents(line(19_999, 'optics', 3))).toBe(59_997);
  });

  it('treats missing/garbage quantities as one unit', () => {
    expect(cartLineSubtotalCents({ price: 1_000 })).toBe(1_000);
    expect(cartLineSubtotalCents({ price: 1_000, quantity: 0 })).toBe(1_000);
  });

  it('sums every line', () => {
    expect(
      cartItemsSubtotalCents([line(10_000, 'optics'), line(5_000, 'knives', 2)]),
    ).toBe(20_000);
  });

  it('sanitises untrusted cents', () => {
    expect(wholeCents(undefined)).toBe(0);
    expect(wholeCents(-500)).toBe(0);
    expect(wholeCents(12.6)).toBe(13);
  });
});

describe('the whole-cart category-weighted Platform Fee', () => {
  it('uses one category rate on items + delivery for a single line', () => {
    const totals = cartTotalsForItems([line(45_000, 'camping-outdoor')], 7_900);
    expect(totals.platformFeeCents).toBe(4_232);
    expect(totals.totalCents).toBe(45_000 + 7_900 + 4_232);
  });

  it('weights category rates by item value, excludes delivery from the weights', () => {
    // R100 @ 7% + R200 @ 9% + R100 delivery = R25 items fee + R8.333 delivery = R33.33.
    const totals = cartTotalsForItems(
      [line(10_000, 'optics'), line(20_000, 'outdoor-clothing-footwear')],
      10_000,
    );
    expect(totals.itemsSubtotalCents).toBe(30_000);
    expect(totals.shippingCents).toBe(10_000);
    expect(totals.platformFeeCents).toBe(3_333);
    expect(totals.totalCents).toBe(43_333);
    // Not the highest category on everything (9% of R400 = R36).
    expect(totals.platformFeeCents).toBeLessThan(3_600);
  });

  it('applies one R10 floor to the aggregate, not one per line', () => {
    const totals = cartTotalsForItems(
      [line(5_000, 'camping-outdoor'), line(5_000, 'self-defence')],
      0,
    );
    expect(totals.platformFeeCents).toBe(1_000);
  });

  it('caps the floor at the base and falls back to 8% on delivery-only bases', () => {
    expect(cartTotalsForItems([line(500, 'camping-outdoor')]).platformFeeCents).toBe(500);
    expect(cartTotalsForItems([], 20_000).platformFeeCents).toBe(1_600);
    expect(
      cartTotalsForItems(
        [
          { price: 0, categorySlug: 'firearms' },
          { price: 0, categorySlug: 'shooting-accessories' },
        ],
        20_000,
      ).platformFeeCents,
    ).toBe(1_600);
  });

  it('applies the blended rate to the first R75,000 then 7% on the excess', () => {
    // Mixed R50,000 @ 8% + R50,000 @ 9% = blended 8.5%: R6,375 + R1,750 = R8,125.
    const mixed = cartTotalsForItems([
      line(5_000_000, 'camping-outdoor'),
      line(5_000_000, 'paintball'),
    ]);
    expect(mixed.platformFeeCents).toBe(812_500);

    // R100,000 of clothing: 9% on the first R75k + 7% on R25k = R8,500.
    const clothing = cartTotalsForItems([
      line(10_000_000, 'outdoor-clothing-footwear'),
    ]);
    expect(clothing.platformFeeCents).toBe(850_000);
    // Seven-percent categories simply stay at 7% above the threshold.
    expect(cartTotalsForItems([line(10_000_000, 'optics')]).platformFeeCents).toBe(
      700_000,
    );
  });

  it('uses the standard 8% preview fallback for a missing/stale category slug', () => {
    expect(cartTotalsForItems([{ price: 100_000 }]).platformFeeCents).toBe(
      categoryMarketplaceFeeCents(100_000, 'camping-outdoor'),
    );
  });

  it('is all zeros for an empty cart — never a lone floor', () => {
    expect(cartTotalsForItems([])).toEqual({
      itemsSubtotalCents: 0,
      shippingCents: 0,
      platformFeeCents: 0,
      totalCents: 0,
    });
  });
});

describe('local remove recalculation', () => {
  const items = [
    { listingId: 'a', price: 10_000, categorySlug: 'optics', quantity: 1 },
    { listingId: 'b', price: 20_000, categorySlug: 'knives', quantity: 2 },
    {
      listingId: 'c',
      price: 30_000,
      categorySlug: 'outdoor-clothing-footwear',
      quantity: 1,
    },
  ];

  it('drops the line and re-prices the category-weighted fee immediately', () => {
    const before = cartTotalsForItems(items, 15_000);
    const after = cartTotalsAfterRemoval(items, 'b', 0);
    expect(after.remainingItems).toBe(2);
    expect(after.itemsSubtotalCents).toBe(40_000);
    expect(after.platformFeeCents).toBe(
      cartTotalsForItems(
        [
          line(10_000, 'optics'),
          line(30_000, 'outdoor-clothing-footwear'),
        ],
        0,
      ).platformFeeCents,
    );
    expect(after.totalCents).toBe(40_000 + after.platformFeeCents);
    expect(after.totalCents).toBeLessThan(before.totalCents);
  });

  it('keeps the remaining seller courier row when a sibling item is removed', () => {
    const after = cartTotalsAfterRemoval(items, 'a', 15_000);
    expect(after.shippingCents).toBe(15_000);
    const expected = cartTotalsForItems(
      [
        line(20_000, 'knives', 2),
        line(30_000, 'outdoor-clothing-footwear'),
      ],
      15_000,
    );
    expect(after.platformFeeCents).toBe(expected.platformFeeCents);
    expect(after.totalCents).toBe(expected.totalCents);
  });

  it('empties to zero when the last line is removed', () => {
    const after = cartTotalsAfterRemoval(
      [{ listingId: 'only', price: 50_000, categorySlug: 'camping-outdoor' }],
      'only',
      0,
    );
    expect(after).toEqual({
      itemsSubtotalCents: 0,
      shippingCents: 0,
      platformFeeCents: 0,
      totalCents: 0,
      remainingItems: 0,
    });
  });
});
