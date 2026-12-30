import { describe, expect, it } from 'vitest';
import {
  cartItemsSubtotalCents,
  cartLineSubtotalCents,
  cartTotalsAfterRemoval,
  cartTotalsForItems,
  shippingSplitCents,
  wholeCents,
} from './cart-totals';

// The buyer pays items + Shipping + Shipping handling shown by the courier
// picker. The Success Fee is a seller deduction and never enters this total.
const line = (price: number, quantity = 1) => ({ price, quantity });

describe('cart line + subtotal arithmetic', () => {
  it('multiplies unit price by quantity', () => {
    expect(cartLineSubtotalCents(line(19_999, 3))).toBe(59_997);
  });

  it('treats missing/garbage quantities as one unit', () => {
    expect(cartLineSubtotalCents({ price: 1_000 })).toBe(1_000);
    expect(cartLineSubtotalCents({ price: 1_000, quantity: 0 })).toBe(1_000);
  });

  it('sums every line', () => {
    expect(
      cartItemsSubtotalCents([line(10_000), line(5_000, 2)]),
    ).toBe(20_000);
  });

  it('sanitises untrusted cents', () => {
    expect(wholeCents(undefined)).toBe(0);
    expect(wholeCents(-500)).toBe(0);
    expect(wholeCents(12.6)).toBe(13);
  });
});

describe('the whole-cart buyer total', () => {
  it('adds items + displayed shipping + handling and no buyer fee', () => {
    const totals = cartTotalsForItems([line(45_000)], 7_900, 790);
    expect(totals.itemsSubtotalCents).toBe(45_000);
    expect(totals.shippingCents).toBe(7_900);
    expect(totals.shippingHandlingCents).toBe(790);
    expect(totals.totalCents).toBe(53_690);
    expect('platformFeeCents' in totals).toBe(false);
  });

  it('sanitises shipping and handling and handles multiple lines', () => {
    const totals = cartTotalsForItems(
      [line(10_000), line(20_000, 2)],
      10_000,
      1_000,
    );
    expect(totals.itemsSubtotalCents).toBe(50_000);
    expect(totals.shippingCents).toBe(10_000);
    expect(totals.shippingHandlingCents).toBe(1_000);
    expect(totals.totalCents).toBe(61_000);
  });

  it('is all zeros for an empty cart', () => {
    expect(cartTotalsForItems([])).toEqual({
      itemsSubtotalCents: 0,
      shippingCents: 0,
      shippingHandlingCents: 0,
      totalCents: 0,
    });
  });

  it('does not invent a fee when the only amount is delivery', () => {
    expect(cartTotalsForItems([], 20_000)).toEqual({
      itemsSubtotalCents: 0,
      shippingCents: 20_000,
      shippingHandlingCents: 0,
      totalCents: 20_000,
    });
  });
});

describe('shipping split from the selected courier options', () => {
  it('consolidates the carrier rates and the 10% handling separately', () => {
    expect(
      shippingSplitCents([
        { priceCents: 5_500, carrierRateCents: 5_000 },
        { priceCents: 8_250, carrierRateCents: 7_500 },
      ]),
    ).toEqual({ shippingCents: 12_500, shippingHandlingCents: 1_250 });
  });

  it('falls back to all-in shipping when an older API omits the carrier rate', () => {
    expect(
      shippingSplitCents([
        { priceCents: 5_500 },
        { priceCents: 8_250, carrierRateCents: 7_500 },
      ]),
    ).toEqual({ shippingCents: 13_000, shippingHandlingCents: 750 });
  });
});

describe('local remove recalculation', () => {
  const items = [
    { listingId: 'a', price: 10_000, quantity: 1 },
    { listingId: 'b', price: 20_000, quantity: 2 },
    { listingId: 'c', price: 30_000, quantity: 1 },
  ];

  it('drops the line and subtracts its subtotal and old delivery', () => {
    const before = cartTotalsForItems(items, 15_000);
    const after = cartTotalsAfterRemoval(items, 'b', 0);
    expect(after.remainingItems).toBe(2);
    expect(after.itemsSubtotalCents).toBe(40_000);
    expect(after.totalCents).toBe(40_000);
    expect(after.totalCents).toBeLessThan(before.totalCents);
  });

  it('keeps the remaining seller courier row when a sibling item is removed', () => {
    const after = cartTotalsAfterRemoval(items, 'a', 15_000);
    expect(after.shippingCents).toBe(15_000);
    expect(after.totalCents).toBe(85_000);
  });

  it('empties to zero when the last line is removed', () => {
    const after = cartTotalsAfterRemoval(
      [{ listingId: 'only', price: 50_000 }],
      'only',
      0,
    );
    expect(after).toEqual({
      itemsSubtotalCents: 0,
      shippingCents: 0,
      shippingHandlingCents: 0,
      totalCents: 0,
      remainingItems: 0,
    });
  });
});
