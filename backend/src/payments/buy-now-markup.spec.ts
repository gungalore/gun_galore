import {
  FeeCalculator,
  MIN_COMMISSION_CENTS,
  successFeeRateBpsForCategorySlug,
} from './fee.calculator';

// NEW MARKETPLACE MODEL — seller sets the ask, keeps item price minus the
// seller-paid Success Fee, and the buyer pays item + delivery only. The file
// name is historical (the old buyer-paid markup model).

const calc = new FeeCalculator();
const R = (rands: number) => Math.round(rands * 100);

describe('listPriceFromSellerAsk', () => {
  it('lists the raw ask — the Success Fee is not baked in', () => {
    const m = calc.listPriceFromSellerAsk(R(450), 800);
    expect(m.sellerAsk).toBe(R(450));
    expect(m.commissionZar).toBe(R(36));
    expect(m.listPrice).toBe(R(450));
  });

  it('uses the supplied leaf/category rate, not one global percentage', () => {
    // These three leaves are on different tiers in the operator's card.
    expect(
      calc.listPriceFromSellerAsk(
        R(5_000),
        successFeeRateBpsForCategorySlug('optics--rifle-scopes'),
      ).commissionZar,
    ).toBe(R(350)); // 7%
    expect(
      calc.listPriceFromSellerAsk(
        R(5_000),
        successFeeRateBpsForCategorySlug('reloading-equipment--reloading-presses'),
      ).commissionZar,
    ).toBe(R(350)); // resolved 7% subtree
    expect(
      calc.listPriceFromSellerAsk(
        R(5_000),
        successFeeRateBpsForCategorySlug('gun-smithing-parts--chassis-systems'),
      ).commissionZar,
    ).toBe(R(400)); // 8%
    expect(
      calc.listPriceFromSellerAsk(
        R(5_000),
        successFeeRateBpsForCategorySlug('optics--night-vision'),
      ).commissionZar,
    ).toBe(R(450)); // 9%
  });

  it('deducts the Success Fee from the seller payout', () => {
    for (const rate of [700, 800, 900]) {
      for (const ask of [R(50), R(450), R(5_000), R(20_000), R(100_000)]) {
        const b = calc.breakdownBuyNow(ask, 0, 0, 1, rate);
        expect(b.commissionZar).toBeGreaterThan(0);
        expect(b.processingFee).toBe(0);
        expect(b.sellerPayout).toBe(ask - b.commissionZar);
        expect(b.buyerTotal).toBe(ask);
      }
    }
  });

  it('applies the high-value tail for a large item', () => {
    expect(calc.listPriceFromSellerAsk(R(100_000), 900).commissionZar).toBe(R(8_500));
    expect(calc.listPriceFromSellerAsk(R(150_000), 700).commissionZar).toBe(R(10_500));
    expect(calc.listPriceFromSellerAsk(R(150_000), 900).commissionZar).toBe(R(12_000));
  });

  it('honours the R10 minimum on a small ask', () => {
    for (const rate of [700, 800, 900]) {
      const m = calc.listPriceFromSellerAsk(R(50), rate);
      expect(m.commissionZar).toBe(MIN_COMMISSION_CENTS);
      expect(m.listPrice).toBe(R(50));
    }
  });

  it('returns zeroes for a zero ask rather than charging the minimum', () => {
    expect(calc.listPriceFromSellerAsk(0)).toEqual({
      sellerAsk: 0,
      commissionZar: 0,
      listPrice: 0,
    });
  });
});

describe('breakdownBuyNow', () => {
  it('deducts the Success Fee from the item only and charges the buyer no fee', () => {
    const b = calc.breakdownBuyNow(R(450), R(79), R(15), 1, 800);
    expect(b.listingPrice).toBe(R(450));
    expect(b.commissionZar).toBe(R(36));
    expect(b.processingFee).toBe(0);
    expect(b.buyerTotal).toBe(R(450) + R(79) + R(15));
    expect(b.sellerPayout).toBe(R(414));
  });

  it('never includes the delivery or margin in the Success Fee base', () => {
    const b = calc.breakdownBuyNow(R(450), R(79), R(15), 1, 700);
    expect(b.commissionZar).toBe(R(31) + 50);
    expect(b.processingFee).toBe(0);
    expect(b.buyerTotal).toBe(R(450) + R(79) + R(15));
  });

  it('deducts from the seller regardless of delivery size', () => {
    for (const ship of [0, R(79), R(500)]) {
      const b = calc.breakdownBuyNow(R(450), ship, R(15), 1, 900);
      expect(b.sellerPayout).toBe(R(409) + 50);
      expect(b.commissionZar).toBe(R(40) + 50);
    }
  });

  it('floors the Success Fee on a tiny item and caps it at the item base', () => {
    expect(calc.breakdownBuyNow(R(50), 0, 0, 1, 800).commissionZar).toBe(
      MIN_COMMISSION_CENTS,
    );
    expect(calc.breakdownBuyNow(R(5), 0, 0, 1, 800).commissionZar).toBe(R(5));
  });
});

describe('multi-buy', () => {
  it('charges the category Success Fee once, after quantity', () => {
    const one = calc.breakdownBuyNow(R(450), 0, 0, 1, 700);
    const two = calc.breakdownBuyNow(R(450), 0, 0, 2, 700);
    expect(two.listingPrice).toBe(one.listingPrice * 2);
    expect(two.commissionZar).toBe(R(63));
  });

  it('deducts the Success Fee from the full multi-unit payout', () => {
    const three = calc.breakdownBuyNow(R(450), 0, 0, 3, 900);
    expect(three.sellerPayout).toBe(R(1_228) + 50);
  });

  it('treats a zero or negative quantity as one', () => {
    const one = calc.breakdownBuyNow(R(450), 0, 0, 1, 800);
    expect(calc.breakdownBuyNow(R(450), 0, 0, 0, 800)).toEqual(one);
  });
});

describe('auction split remains separate', () => {
  it('charges the buyer 5% of (hammer + delivery) and the seller 5% of the hammer', () => {
    const b = calc.breakdownAuction(R(20_000), R(200), 0);
    expect(b.listingPrice).toBe(R(20_000));
    expect(b.processingFee).toBe(R(1_010));
    expect(b.commissionZar).toBe(R(1_000));
    expect(b.sellerPayout).toBe(R(19_000));
    expect(b.buyerTotal).toBe(R(20_000) + R(200) + R(1_010));
  });

  it('floors the buyer fee at R10 on a tiny hammer', () => {
    const b = calc.breakdownAuction(R(50));
    expect(b.processingFee).toBe(MIN_COMMISSION_CENTS);
  });
});
