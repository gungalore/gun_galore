import { categories } from '../../prisma/category-tree';
import {
  AUCTION_SPLIT_RATE,
  DEFAULT_PLATFORM_FEE_RATE_BPS,
  FeeCalculator,
  HIGH_VALUE_RATE_BPS,
  HIGH_VALUE_THRESHOLD_CENTS,
  MIN_COMMISSION_CENTS,
  PLATFORM_FEE_RATE_BPS,
  marketplacePlatformFeeCents,
  platformFeeRateBpsForCategorySlug,
} from './fee.calculator';

const R = (rands: number) => Math.round(rands * 100);

describe('the category rate card', () => {
  it('exports the approved 7% / 8% / 9% card for every root category', () => {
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
    expect(MIN_COMMISSION_CENTS).toBe(1_000);
    expect(HIGH_VALUE_THRESHOLD_CENTS).toBe(7_500_000);
    expect(HIGH_VALUE_RATE_BPS).toBe(700);
    expect(AUCTION_SPLIT_RATE).toBe(0.05);
  });

  it('has an explicit rate for every canonical root (including inactive Ammo)', () => {
    const rates: Readonly<Record<string, number>> = PLATFORM_FEE_RATE_BPS;
    for (const category of categories) {
      expect(Object.prototype.hasOwnProperty.call(rates, category.slug)).toBe(true);
      expect([700, 800, 900]).toContain(rates[category.slug]);
    }
    expect(Object.keys(PLATFORM_FEE_RATE_BPS)).toHaveLength(categories.length);
  });

  it('resolves a child to its root and an unknown slug to the 8% default', () => {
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
  it('charges nothing on a zero base', () => {
    expect(marketplacePlatformFeeCents([])).toBe(0);
    expect(marketplacePlatformFeeCents([{ itemSubtotalCents: 0, rateBps: 900 }])).toBe(0);
    expect(marketplacePlatformFeeCents([{ itemSubtotalCents: -10_000, rateBps: 800 }])).toBe(0);
  });

  it('applies the category rate on (item + delivery) for one line', () => {
    // R450 item + R79 delivery at 8% = R42.32.
    expect(
      marketplacePlatformFeeCents(
        [{ itemSubtotalCents: R(450), rateBps: 800 }],
        R(79),
      ),
    ).toBe(4_232);
    // R36,500 rifle scope at 7% = R2,555.
    expect(
      marketplacePlatformFeeCents([{ itemSubtotalCents: R(36_500), rateBps: 700 }]),
    ).toBe(R(2_555));
    // R600 rest bag at 9% = R54.
    expect(
      marketplacePlatformFeeCents([{ itemSubtotalCents: R(600), rateBps: 900 }]),
    ).toBe(R(54));
  });

  it('uses the exact rational weighted rate — no intermediate bps rounding', () => {
    // R100 at 7% + R200 at 9% = R7 + R18 = R25 exactly.
    // Rounding the 833.333... bps blend to 833 bps would give R24.99.
    expect(
      marketplacePlatformFeeCents([
        { itemSubtotalCents: R(100), rateBps: 700 },
        { itemSubtotalCents: R(200), rateBps: 900 },
      ]),
    ).toBe(R(25));

    // The same mix with R100 delivery: R25 + 8.3333...% of R100 = R33.33.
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

  it('applies ONE R10 floor to the aggregate, capped at the base', () => {
    expect(
      marketplacePlatformFeeCents([
        { itemSubtotalCents: R(50), rateBps: 800 },
        { itemSubtotalCents: R(50), rateBps: 900 },
      ]),
    ).toBe(MIN_COMMISSION_CENTS);
    // R40 at 8% is R3.20 -> floored to R10.
    expect(marketplacePlatformFeeCents([{ itemSubtotalCents: R(40), rateBps: 800 }])).toBe(
      1_000,
    );
    // A R5 base cannot carry more than R5.
    expect(marketplacePlatformFeeCents([{ itemSubtotalCents: 500, rateBps: 800 }])).toBe(500);
  });

  it('uses the standard 8% fallback when all item subtotals are zero', () => {
    // R200 delivery only: 8% = R16, not R14 (7%) or R18 (9%).
    expect(
      marketplacePlatformFeeCents(
        [
          { itemSubtotalCents: 0, rateBps: 700 },
          { itemSubtotalCents: 0, rateBps: 900 },
        ],
        R(200),
      ),
    ).toBe(R(16));
    // Empty lines with delivery still use the same fallback.
    expect(marketplacePlatformFeeCents([], R(200))).toBe(R(16));
  });

  it('charges the blended category rate on the first R75,000, then 7%', () => {
    // 9% on R100,000 = R6,750 (first R75k) + R1,750 (7% of R25k) = R8,500.
    expect(
      marketplacePlatformFeeCents([{ itemSubtotalCents: R(100_000), rateBps: 900 }]),
    ).toBe(R(8_500));
    // 8% on R100,000 = R6,000 + R1,750 = R7,750.
    expect(
      marketplacePlatformFeeCents([{ itemSubtotalCents: R(100_000), rateBps: 800 }]),
    ).toBe(R(7_750));
    // 7% is already the tail rate: flat R7,000 on R100,000.
    expect(
      marketplacePlatformFeeCents([{ itemSubtotalCents: R(100_000), rateBps: 700 }]),
    ).toBe(R(7_000));
    // At exactly R75,000, a 9% line still pays 9% on all of it.
    expect(
      marketplacePlatformFeeCents([{ itemSubtotalCents: R(75_000), rateBps: 900 }]),
    ).toBe(R(6_750));
    // Mixed R50k@8 + R50k@9 = weighted 8.5%: R6,375 + R1,750 = R8,125.
    expect(
      marketplacePlatformFeeCents([
        { itemSubtotalCents: R(50_000), rateBps: 800 },
        { itemSubtotalCents: R(50_000), rateBps: 900 },
      ]),
    ).toBe(R(8_125));
  });

  it('rounds only the final raw fee to the nearest cent', () => {
    // R111.13 at 9% = 1000.17c -> R10.00 (clears the floor).
    expect(
      marketplacePlatformFeeCents([{ itemSubtotalCents: 11_113, rateBps: 900 }]),
    ).toBe(1_000);
    // R111.17 at 9% = 1000.53c -> rounds up to 1001c.
    expect(
      marketplacePlatformFeeCents([{ itemSubtotalCents: 11_117, rateBps: 900 }]),
    ).toBe(1_001);
  });

  it('rejects an invalid basis-point rate', () => {
    expect(() =>
      marketplacePlatformFeeCents([{ itemSubtotalCents: R(100), rateBps: 7.5 }]),
    ).toThrow(/rateBps/);
    expect(() =>
      marketplacePlatformFeeCents([{ itemSubtotalCents: R(100), rateBps: 10_001 }]),
    ).toThrow(/rateBps/);
    expect(() =>
      marketplacePlatformFeeCents([{ itemSubtotalCents: R(100), rateBps: -1 }]),
    ).toThrow(/rateBps/);
  });
});

describe('FeeCalculator.calculateAuctionFees — unchanged 5/5 split', () => {
  const fees = new FeeCalculator();

  it('splits 10% into 5% buyer (hammer + delivery) and 5% seller (hammer)', () => {
    expect(fees.calculateAuctionFees(100_000, 5_000)).toEqual({
      buyerFee: 5_250,
      sellerFee: 5_000,
    });
    expect(fees.calculateAuctionFees(200_000, 0)).toEqual({
      buyerFee: 10_000,
      sellerFee: 10_000,
    });
  });

  it('floors the buyer fee at R10 and caps it at the base', () => {
    expect(fees.calculateAuctionFees(10_000)).toEqual({
      buyerFee: 1_000,
      sellerFee: 500,
    });
    expect(fees.calculateAuctionFees(800, 0)).toEqual({
      buyerFee: 800,
      sellerFee: 40,
    });
  });

  it('rounds both halves and is zero on a zero hammer', () => {
    expect(fees.calculateAuctionFees(20_010)).toEqual({
      buyerFee: 1_001,
      sellerFee: 1_001,
    });
    expect(fees.calculateAuctionFees(0, 5_000)).toEqual({ buyerFee: 0, sellerFee: 0 });
  });
});

describe('FeeCalculator.breakdownBuyNow — category Marketplace card', () => {
  const fees = new FeeCalculator();

  it('uses the resolved category rate on item × qty + delivery; seller gets the full ask', () => {
    // R450 at the standard 8%, R79 shipping + R15 legacy handling.
    expect(fees.breakdownBuyNow(R(450), R(79), R(15), 1, 800)).toEqual({
      listingPrice: R(450),
      shippingCost: R(79),
      shippingHandlingCents: R(15),
      commissionZar: 0,
      // 8% of (R450 + R79 + R15) = R43.52.
      processingFee: 4_352,
      buyerTotal: R(450) + R(79) + R(15) + 4_352,
      sellerPayout: R(450),
    });
  });

  it('multiplies the item by quantity and charges delivery once', () => {
    const b = fees.breakdownBuyNow(R(450), R(50), 0, 2, 700);
    expect(b.listingPrice).toBe(R(900));
    // R900 × 7% = R63; fee base includes R50 delivery = R66.50.
    expect(b.processingFee).toBe(R(66) + 50);
    expect(b.buyerTotal).toBe(R(900) + R(50) + R(66) + 50);
    expect(b.sellerPayout).toBe(R(900));
  });

  it('treats a zero or negative quantity as one', () => {
    const one = fees.breakdownBuyNow(R(450), 0, 0, 1, 800);
    expect(fees.breakdownBuyNow(R(450), 0, 0, 0, 800)).toEqual(one);
  });

  it('applies the R10 floor to a tiny item and caps it at the base', () => {
    const tiny = fees.breakdownBuyNow(R(50), 0, 0, 1, 800);
    expect(tiny.processingFee).toBe(MIN_COMMISSION_CENTS);
    const fiveRand = fees.breakdownBuyNow(R(5), 0, 0, 1, 800);
    expect(fiveRand.processingFee).toBe(R(5));
  });

  it('keeps the floor capped when the item is free but delivery is not', () => {
    const b = fees.breakdownBuyNow(0, R(50), 0, 1, 700);
    // Free-item fallback is standard 8% of R50 = R4 -> floor R10, under base.
    expect(b.processingFee).toBe(MIN_COMMISSION_CENTS);
    expect(b.buyerTotal).toBe(R(60));
    expect(b.sellerPayout).toBe(0);
  });

  it('uses the category rate and the R75k tail for a high-value single item', () => {
    const b = fees.breakdownBuyNow(R(100_000), 0, 0, 1, 900);
    expect(b.processingFee).toBe(R(8_500));
    expect(b.buyerTotal).toBe(R(108_500));
    expect(b.sellerPayout).toBe(R(100_000));
    expect(b.commissionZar).toBe(0);
  });
});

describe('FeeCalculator.breakdownAuction — buyer 5%, seller 5%', () => {
  const fees = new FeeCalculator();

  it('builds the winner checkout with the split', () => {
    expect(fees.breakdownAuction(100_000, 5_000)).toEqual({
      listingPrice: 100_000,
      shippingCost: 5_000,
      shippingHandlingCents: 0,
      commissionZar: 5_000,
      processingFee: 5_250,
      buyerTotal: 110_250,
      sellerPayout: 95_000,
    });
  });

  it('caps a sub-R10 buyer fee at the base and still deducts the seller half', () => {
    const b = fees.breakdownAuction(800, 0);
    expect(b.processingFee).toBe(800);
    expect(b.commissionZar).toBe(40);
    expect(b.buyerTotal).toBe(1_600);
    expect(b.sellerPayout).toBe(760);
  });

  it('is zero money on a zero hammer', () => {
    expect(fees.breakdownAuction(0, 0)).toEqual({
      listingPrice: 0,
      shippingCost: 0,
      shippingHandlingCents: 0,
      commissionZar: 0,
      processingFee: 0,
      buyerTotal: 0,
      sellerPayout: 0,
    });
  });
});

describe('FeeCalculator.listPriceFromSellerAsk — estimate only, ask unchanged', () => {
  const fees = new FeeCalculator();

  it('returns the seller ask unchanged and the item-only estimate at the category rate', () => {
    expect(fees.listPriceFromSellerAsk(R(100_000), 700)).toEqual({
      sellerAsk: R(100_000),
      commissionZar: R(7_000),
      listPrice: R(100_000),
    });
    expect(fees.listPriceFromSellerAsk(R(450), 800)).toEqual({
      sellerAsk: R(450),
      commissionZar: R(36),
      listPrice: R(450),
    });
  });

  it('floors a tiny ask and uses the standard rate when no rate is supplied', () => {
    expect(fees.listPriceFromSellerAsk(R(50), 800)).toEqual({
      sellerAsk: R(50),
      commissionZar: 1_000,
      listPrice: R(50),
    });
    expect(fees.listPriceFromSellerAsk(R(450)).commissionZar).toBe(R(36));
    expect(fees.listPriceFromSellerAsk(0)).toEqual({
      sellerAsk: 0,
      commissionZar: 0,
      listPrice: 0,
    });
  });

  it('applies the high-value tail to the estimate as well', () => {
    expect(fees.listPriceFromSellerAsk(R(100_000), 900).commissionZar).toBe(R(8_500));
  });
});

describe('FeeCalculator.calculateMarketplaceFee', () => {
  it('delegates to the pure exact order calculation', () => {
    const lines = [
      { itemSubtotalCents: R(100), rateBps: 700 },
      { itemSubtotalCents: R(200), rateBps: 900 },
    ];
    expect(new FeeCalculator().calculateMarketplaceFee(lines, R(100))).toBe(
      marketplacePlatformFeeCents(lines, R(100)),
    );
  });
});
