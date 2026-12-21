import { describe, expect, it } from 'vitest';
import {
  AUCTION_SPLIT_RATE,
  DEFAULT_PLATFORM_FEE_RATE_BPS,
  HIGH_VALUE_RATE_BPS,
  HIGH_VALUE_THRESHOLD_CENTS,
  MIN_PLATFORM_FEE_CENTS,
  PLATFORM_FEE_RATE_BPS,
  auctionBuyerFeeCents,
  auctionPayoutCents,
  buyNowPayoutCents,
  categoryMarketplaceFeeCents,
  marketplacePlatformFeeCents,
  platformFeeForCents,
  platformFeePctOfItem,
  platformFeeRateBpsForCategorySlug,
} from './platform-fee';

const R = (rand: number) => rand * 100;

describe('the category rate card', () => {
  it('mirrors the approved 7/8/9% card and constants', () => {
    expect(PLATFORM_FEE_RATE_BPS).toEqual({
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
    });
    expect(DEFAULT_PLATFORM_FEE_RATE_BPS).toBe(800);
    expect(MIN_PLATFORM_FEE_CENTS).toBe(1_000);
    expect(HIGH_VALUE_THRESHOLD_CENTS).toBe(7_500_000);
    expect(HIGH_VALUE_RATE_BPS).toBe(700);
    expect(AUCTION_SPLIT_RATE).toBe(0.05);
  });

  it('resolves a child to its root and an unknown slug to 8%', () => {
    expect(platformFeeRateBpsForCategorySlug('optics--rifle-scopes')).toBe(700);
    expect(platformFeeRateBpsForCategorySlug('firearms--pistols')).toBe(700);
    expect(platformFeeRateBpsForCategorySlug('paintball--paintball-markers')).toBe(900);
    expect(platformFeeRateBpsForCategorySlug('camping-outdoor--tents')).toBe(800);
    expect(platformFeeRateBpsForCategorySlug('camping-outdoor')).toBe(800);
    expect(platformFeeRateBpsForCategorySlug('new-root--child')).toBe(800);
    expect(platformFeeRateBpsForCategorySlug('')).toBe(800);
    expect(platformFeeRateBpsForCategorySlug(null)).toBe(800);
    expect(platformFeeRateBpsForCategorySlug(undefined)).toBe(800);
  });
});

describe('marketplacePlatformFeeCents — the exact formula', () => {
  it('charges nothing on a zero base and tolerates junk amounts', () => {
    expect(marketplacePlatformFeeCents([])).toBe(0);
    expect(marketplacePlatformFeeCents([{ itemSubtotalCents: 0, rateBps: 900 }])).toBe(0);
    expect(marketplacePlatformFeeCents([{ itemSubtotalCents: -10_000, rateBps: 800 }])).toBe(0);
  });

  it('applies the category rate on items + delivery for one line', () => {
    expect(
      marketplacePlatformFeeCents([{ itemSubtotalCents: R(450), rateBps: 800 }], R(79)),
    ).toBe(4_232);
    expect(categoryMarketplaceFeeCents(R(36_500), 'optics--rifle-scopes')).toBe(R(2_555));
    expect(categoryMarketplaceFeeCents(R(600), 'shooting-accessories--rest-bags')).toBe(R(54));
  });

  it('keeps the blended rate exact — no intermediate basis-point rounding', () => {
    // R100 @ 7% + R200 @ 9% = R7 + R18 = R25. Rounding 833.33 bps would lose a cent.
    expect(
      marketplacePlatformFeeCents([
        { itemSubtotalCents: R(100), rateBps: 700 },
        { itemSubtotalCents: R(200), rateBps: 900 },
      ]),
    ).toBe(R(25));
    expect(
      marketplacePlatformFeeCents(
        [
          { itemSubtotalCents: R(100), rateBps: 700 },
          { itemSubtotalCents: R(200), rateBps: 900 },
        ],
        R(100),
      ),
    ).toBe(R(33) + 33);
  });

  it('applies ONE R10 floor to the aggregate and caps it at the base', () => {
    expect(
      marketplacePlatformFeeCents([
        { itemSubtotalCents: R(50), rateBps: 800 },
        { itemSubtotalCents: R(50), rateBps: 900 },
      ]),
    ).toBe(MIN_PLATFORM_FEE_CENTS);
    expect(marketplacePlatformFeeCents([{ itemSubtotalCents: R(40), rateBps: 800 }])).toBe(
      1_000,
    );
    expect(marketplacePlatformFeeCents([{ itemSubtotalCents: 500, rateBps: 800 }])).toBe(500);
  });

  it('uses the standard 8% fallback when every item subtotal is zero', () => {
    expect(
      marketplacePlatformFeeCents(
        [
          { itemSubtotalCents: 0, rateBps: 700 },
          { itemSubtotalCents: 0, rateBps: 900 },
        ],
        R(200),
      ),
    ).toBe(R(16));
    expect(marketplacePlatformFeeCents([], R(200))).toBe(R(16));
  });

  it('charges the blended category rate on the first R75,000, then 7%', () => {
    expect(marketplacePlatformFeeCents([{ itemSubtotalCents: R(100_000), rateBps: 900 }])).toBe(
      R(8_500),
    );
    expect(marketplacePlatformFeeCents([{ itemSubtotalCents: R(100_000), rateBps: 800 }])).toBe(
      R(7_750),
    );
    expect(marketplacePlatformFeeCents([{ itemSubtotalCents: R(100_000), rateBps: 700 }])).toBe(
      R(7_000),
    );
    expect(marketplacePlatformFeeCents([{ itemSubtotalCents: R(75_000), rateBps: 900 }])).toBe(
      R(6_750),
    );
    expect(
      marketplacePlatformFeeCents([
        { itemSubtotalCents: R(50_000), rateBps: 800 },
        { itemSubtotalCents: R(50_000), rateBps: 900 },
      ]),
    ).toBe(R(8_125));
  });

  it('rounds only the final raw fee to the nearest cent, halves up', () => {
    expect(marketplacePlatformFeeCents([{ itemSubtotalCents: 11_113, rateBps: 900 }])).toBe(
      1_000,
    );
    expect(marketplacePlatformFeeCents([{ itemSubtotalCents: 11_117, rateBps: 900 }])).toBe(
      1_001,
    );
  });

  it('rejects a non-integer or out-of-range basis-point rate', () => {
    for (const rateBps of [7.5, 10_001, -1]) {
      expect(() =>
        marketplacePlatformFeeCents([{ itemSubtotalCents: R(100), rateBps }]),
      ).toThrow(/rateBps/);
    }
  });
});

describe('the auction split and payouts stay unchanged', () => {
  it('charges the buyer 5%, floored at R10 and capped at the base', () => {
    expect(auctionBuyerFeeCents(R(1_000))).toBe(R(50));
    expect(auctionBuyerFeeCents(R(100))).toBe(MIN_PLATFORM_FEE_CENTS);
    expect(auctionBuyerFeeCents(800)).toBe(800);
  });

  it('routes the single-line preview to the right schedule', () => {
    expect(platformFeeForCents(R(600), false, 'shooting-accessories')).toBe(R(54));
    expect(platformFeeForCents(R(1_000), false, 'optics')).toBe(R(70));
    expect(platformFeeForCents(R(1_000), true, 'optics')).toBe(R(50));
  });

  it('pays Marketplace sellers their full ask and auction sellers hammer less 5%', () => {
    expect(buyNowPayoutCents(R(1_000))).toBe(R(1_000));
    expect(auctionPayoutCents(R(1_000))).toBe(R(950));
    expect(auctionPayoutCents(0)).toBe(0);
  });

  it('never charges more than the base and reports the effective item rate', () => {
    for (const cents of [1, 10, 500, 999, 1_000, 1_001, 250_000]) {
      expect(categoryMarketplaceFeeCents(cents, 'optics')).toBeLessThanOrEqual(cents);
      expect(auctionBuyerFeeCents(cents)).toBeLessThanOrEqual(cents);
    }
    expect(platformFeePctOfItem(R(1_000), 'optics')).toBeCloseTo(7, 6);
    expect(platformFeePctOfItem(R(100), 'shooting-accessories')).toBeCloseTo(10, 6);
    expect(platformFeePctOfItem(0, 'optics')).toBe(0);
  });
});
