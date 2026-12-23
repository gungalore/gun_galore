import { describe, expect, it } from 'vitest';
import {
  AUCTION_SPLIT_RATE,
  DEFAULT_PLATFORM_FEE_RATE_BPS,
  HIGH_VALUE_RATE_BPS,
  HIGH_VALUE_THRESHOLD_CENTS,
  MIN_PLATFORM_FEE_CENTS,
  SHIPPING_HANDLING_RATE,
  SUCCESS_FEE_RATE_BPS,
  auctionBuyerFeeCents,
  auctionPayoutCents,
  buyNowPayoutCents,
  categorySuccessFeeCents,
  displayShippingCents,
  marketplaceSuccessFeeCents,
  shippingHandlingCentsFor,
  successFeePctOfItem,
  successFeeRateBpsForCategorySlug,
} from './platform-fee';

const R = (rand: number) => rand * 100;

describe('the category Success Fee card', () => {
  it('mirrors the 2026-12-23 per-category card and constants', () => {
    expect(SUCCESS_FEE_RATE_BPS).toEqual({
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
    });
    expect(DEFAULT_PLATFORM_FEE_RATE_BPS).toBe(800);
    expect(MIN_PLATFORM_FEE_CENTS).toBe(1_000);
    expect(HIGH_VALUE_THRESHOLD_CENTS).toBe(7_500_000);
    expect(HIGH_VALUE_RATE_BPS).toBe(700);
    expect(SHIPPING_HANDLING_RATE).toBe(0.1);
    expect(AUCTION_SPLIT_RATE).toBe(0.05);
  });

  it('matches the most-specific category and inherits from a longer parent slug', () => {
    expect(successFeeRateBpsForCategorySlug('optics--rifle-scopes')).toBe(700);
    expect(successFeeRateBpsForCategorySlug('optics--binoculars')).toBe(800);
    expect(successFeeRateBpsForCategorySlug('optics--drones')).toBe(900);
    expect(successFeeRateBpsForCategorySlug('firearms--pistols')).toBe(700);
    expect(successFeeRateBpsForCategorySlug('firearms--bespoke-rifles')).toBe(800);
    expect(successFeeRateBpsForCategorySlug('optics--rifle-scopes--premium')).toBe(700);
    expect(successFeeRateBpsForCategorySlug('optics--scope-mounts')).toBe(700);
    expect(successFeeRateBpsForCategorySlug('optics--scope-mounts--rings')).toBe(700);
    expect(successFeeRateBpsForCategorySlug('reloading-equipment')).toBe(700);
    expect(successFeeRateBpsForCategorySlug('overlanding')).toBe(700);
    expect(successFeeRateBpsForCategorySlug('reloading-components')).toBe(700);
    expect(successFeeRateBpsForCategorySlug('shooting-accessories')).toBe(700);
    expect(successFeeRateBpsForCategorySlug('camping-outdoor--tents')).toBe(700);
    expect(successFeeRateBpsForCategorySlug('paintball')).toBe(800);
  });

  it('throws rather than guessing a rate for a missing or unmapped category', () => {
    for (const slug of ['', null, undefined, 'new-root--child', 'optics']) {
      expect(() => successFeeRateBpsForCategorySlug(slug)).toThrow(/Success Fee rate/);
    }
  });
});

describe('marketplaceSuccessFeeCents — the exact formula', () => {
  it('charges nothing on a zero item subtotal and tolerates junk amounts', () => {
    expect(marketplaceSuccessFeeCents([])).toBe(0);
    expect(marketplaceSuccessFeeCents([{ itemSubtotalCents: 0, rateBps: 900 }])).toBe(0);
    expect(marketplaceSuccessFeeCents([{ itemSubtotalCents: -10_000, rateBps: 800 }])).toBe(0);
  });

  it('applies the category rate to the item subtotal only', () => {
    expect(categorySuccessFeeCents(R(450), 'camping-outdoor')).toBe(R(31.5));
    expect(categorySuccessFeeCents(R(36_500), 'optics--rifle-scopes')).toBe(R(2_555));
    expect(categorySuccessFeeCents(R(600), 'shooting-accessories')).toBe(R(42));
    expect(categorySuccessFeeCents(R(1_000), 'reloading-equipment')).toBe(R(70));
    expect(categorySuccessFeeCents(R(1_000), 'overlanding')).toBe(R(70));
  });

  it('keeps the blended rate exact — no intermediate basis-point rounding', () => {
    // R100 @ 7% + R200 @ 9% = R7 + R18 = R25. Rounding 833.33 bps would lose a cent.
    expect(
      marketplaceSuccessFeeCents([
        { itemSubtotalCents: R(100), rateBps: 700 },
        { itemSubtotalCents: R(200), rateBps: 900 },
      ]),
    ).toBe(R(25));
  });

  it('applies ONE R10 floor to the aggregate and caps it at the item subtotal', () => {
    expect(
      marketplaceSuccessFeeCents([
        { itemSubtotalCents: R(50), rateBps: 800 },
        { itemSubtotalCents: R(50), rateBps: 900 },
      ]),
    ).toBe(MIN_PLATFORM_FEE_CENTS);
    expect(marketplaceSuccessFeeCents([{ itemSubtotalCents: R(40), rateBps: 800 }])).toBe(
      1_000,
    );
    expect(marketplaceSuccessFeeCents([{ itemSubtotalCents: 500, rateBps: 800 }])).toBe(500);
  });

  it('uses the blended category rate on the first R75,000, then 7%', () => {
    expect(marketplaceSuccessFeeCents([{ itemSubtotalCents: R(100_000), rateBps: 900 }])).toBe(
      R(8_500),
    );
    expect(marketplaceSuccessFeeCents([{ itemSubtotalCents: R(100_000), rateBps: 800 }])).toBe(
      R(7_750),
    );
    expect(marketplaceSuccessFeeCents([{ itemSubtotalCents: R(100_000), rateBps: 700 }])).toBe(
      R(7_000),
    );
    expect(marketplaceSuccessFeeCents([{ itemSubtotalCents: R(75_000), rateBps: 900 }])).toBe(
      R(6_750),
    );
    expect(
      marketplaceSuccessFeeCents([
        { itemSubtotalCents: R(50_000), rateBps: 800 },
        { itemSubtotalCents: R(50_000), rateBps: 900 },
      ]),
    ).toBe(R(8_125));
  });

  it('rounds only the final raw fee to the nearest cent, halves up', () => {
    expect(marketplaceSuccessFeeCents([{ itemSubtotalCents: 11_113, rateBps: 900 }])).toBe(
      1_000,
    );
    expect(marketplaceSuccessFeeCents([{ itemSubtotalCents: 11_117, rateBps: 900 }])).toBe(
      1_001,
    );
  });

  it('rejects a non-integer or out-of-range basis-point rate', () => {
    for (const rateBps of [7.5, 10_001, -1]) {
      expect(() =>
        marketplaceSuccessFeeCents([{ itemSubtotalCents: R(100), rateBps }]),
      ).toThrow(/rateBps/);
    }
  });
});

describe('the auction split and delivery margin', () => {
  it('keeps the auction split unchanged', () => {
    expect(auctionBuyerFeeCents(R(1_000))).toBe(R(50));
    expect(auctionBuyerFeeCents(R(100))).toBe(MIN_PLATFORM_FEE_CENTS);
    expect(auctionBuyerFeeCents(800)).toBe(800);
    expect(auctionPayoutCents(R(1_000))).toBe(R(950));
    expect(auctionPayoutCents(0)).toBe(0);
  });

  it('computes the seller payout after the Success Fee', () => {
    expect(buyNowPayoutCents(R(1_000), 'optics--rifle-scopes')).toBe(R(930));
    expect(buyNowPayoutCents(R(1_000), 'reloading-equipment')).toBe(R(930));
    expect(buyNowPayoutCents(R(100), 'shooting-accessories')).toBe(R(90));
  });

  it('never charges more than the item subtotal and reports the effective item rate', () => {
    for (const cents of [1, 10, 500, 999, 1_000, 1_001, 250_000]) {
      expect(categorySuccessFeeCents(cents, 'optics--rifle-scopes')).toBeLessThanOrEqual(cents);
      expect(auctionBuyerFeeCents(cents)).toBeLessThanOrEqual(cents);
    }
    expect(successFeePctOfItem(R(1_000), 'optics--rifle-scopes')).toBeCloseTo(7, 6);
    expect(successFeePctOfItem(R(100), 'shooting-accessories')).toBeCloseTo(10, 6);
    expect(successFeePctOfItem(0, 'optics--rifle-scopes')).toBe(0);
  });

  it('adds 10% to a pure carrier quote for the buyer-facing delivery price', () => {
    expect(shippingHandlingCentsFor(11_495)).toBe(1_150);
    expect(displayShippingCents(11_495)).toBe(12_645);
    expect(shippingHandlingCentsFor(0)).toBe(0);
  });
});
