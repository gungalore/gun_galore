import { categories } from '../../prisma/category-tree';
import {
  AUCTION_SPLIT_RATE,
  DEFAULT_PLATFORM_FEE_RATE_BPS,
  FeeCalculator,
  HIGH_VALUE_RATE_BPS,
  HIGH_VALUE_THRESHOLD_CENTS,
  MIN_COMMISSION_CENTS,
  SUCCESS_FEE_RATE_BPS,
  SHIPPING_HANDLING_RATE,
  marketplacePlatformFeeCents,
  successFeeRateBpsForCategorySlug,
  shippingHandlingCentsFor,
} from './fee.calculator';

const R = (rands: number) => Math.round(rands * 100);

describe('the category rate card', () => {
  it('exports the approved category rules and pricing constants', () => {
    expect(SUCCESS_FEE_RATE_BPS['air-rifles']).toBe(900);
    expect(SUCCESS_FEE_RATE_BPS.overlanding).toBe(700);
    expect(SUCCESS_FEE_RATE_BPS['reloading-equipment']).toBe(700);
    expect(MIN_COMMISSION_CENTS).toBe(1_000);
    expect(HIGH_VALUE_THRESHOLD_CENTS).toBe(7_500_000);
    expect(HIGH_VALUE_RATE_BPS).toBe(700);
    expect(AUCTION_SPLIT_RATE).toBe(0.05);
    expect(SHIPPING_HANDLING_RATE).toBe(0.1);
    expect(shippingHandlingCentsFor(21_695)).toBe(2_170);
  });

  it('resolves every active sellable category from the new leaf/subtree card', () => {
    for (const category of categories.filter((c) => c.isActive)) {
      if (['ammo', 'firearms', 'optics', 'hunting-packages-experiences'].includes(category.slug)) {
        continue;
      }
      expect([700, 800, 900]).toContain(successFeeRateBpsForCategorySlug(category.slug));
    }
  });

  it('prefers the most-specific category and inherits whole-tree rules', () => {
    expect(successFeeRateBpsForCategorySlug('optics--rifle-scopes')).toBe(700);
    expect(successFeeRateBpsForCategorySlug('optics--night-vision')).toBe(900);
    expect(successFeeRateBpsForCategorySlug('firearms--pistols')).toBe(700);
    expect(successFeeRateBpsForCategorySlug('firearms--bespoke-rifles')).toBe(800);
    expect(successFeeRateBpsForCategorySlug('paintball--paintball-markers')).toBe(800);
    expect(successFeeRateBpsForCategorySlug('camping-outdoor--tents')).toBe(700);
    expect(successFeeRateBpsForCategorySlug('shooting-accessories--anything')).toBe(700);
    expect(successFeeRateBpsForCategorySlug('air-rifles--air-rifles-pcp')).toBe(900);
    expect(successFeeRateBpsForCategorySlug('reloading-equipment--presses')).toBe(700);
    expect(successFeeRateBpsForCategorySlug('overlanding--winches-and-winch-accessories')).toBe(700);
    expect(() => successFeeRateBpsForCategorySlug('new-root--child')).toThrow(/no rate card/);
    expect(successFeeRateBpsForCategorySlug('')).toBe(800);
    expect(successFeeRateBpsForCategorySlug(null)).toBe(800);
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

describe('FeeCalculator.breakdownBuyNow — seller-paid Success Fee, item only', () => {
  const fees = new FeeCalculator();

  it('deducts 8% of the item only; delivery is added to the buyer total', () => {
    expect(fees.breakdownBuyNow(R(450), R(79), R(15), 1, 800)).toEqual({
      listingPrice: R(450),
      shippingCost: R(79),
      shippingHandlingCents: R(15),
      commissionZar: 3_600,
      processingFee: 0,
      buyerTotal: R(450) + R(79) + R(15),
      sellerPayout: R(414),
    });
  });

  it('multiplies the item by quantity, charges delivery once and never fees delivery', () => {
    const b = fees.breakdownBuyNow(R(450), R(50), 0, 2, 700);
    expect(b.listingPrice).toBe(R(900));
    expect(b.commissionZar).toBe(R(63));
    expect(b.processingFee).toBe(0);
    expect(b.buyerTotal).toBe(R(950));
    expect(b.sellerPayout).toBe(R(837));
  });

  it('treats a zero or negative quantity as one', () => {
    const one = fees.breakdownBuyNow(R(450), 0, 0, 1, 800);
    expect(fees.breakdownBuyNow(R(450), 0, 0, 0, 800)).toEqual(one);
  });

  it('applies the R10 floor to a tiny item and caps it at the base', () => {
    const tiny = fees.breakdownBuyNow(R(50), 0, 0, 1, 800);
    expect(tiny.commissionZar).toBe(MIN_COMMISSION_CENTS);
    expect(tiny.processingFee).toBe(0);
    const fiveRand = fees.breakdownBuyNow(R(5), 0, 0, 1, 800);
    expect(fiveRand.commissionZar).toBe(R(5));
  });

  it('charges no Success Fee when the item itself is free', () => {
    const b = fees.breakdownBuyNow(0, R(50), 0, 1, 700);
    expect(b.commissionZar).toBe(0);
    expect(b.buyerTotal).toBe(R(50));
    expect(b.sellerPayout).toBe(0);
  });

  it('uses the category rate and the R75k tail for a high-value single item', () => {
    const b = fees.breakdownBuyNow(R(100_000), 0, 0, 1, 900);
    expect(b.commissionZar).toBe(R(8_500));
    expect(b.processingFee).toBe(0);
    expect(b.buyerTotal).toBe(R(100_000));
    expect(b.sellerPayout).toBe(R(91_500));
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
