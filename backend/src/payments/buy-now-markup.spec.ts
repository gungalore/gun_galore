import {
  FeeCalculator,
  MIN_COMMISSION_CENTS,
  marketplacePlatformFeeCents,
  platformFeeRateBpsForCategorySlug,
} from './fee.calculator';

// MARKETPLACE — seller names what they want to receive and gets exactly that.
// Their ask IS the listed price; the buyer-paid Platform Fee is the
// category-based card at checkout on (item + delivery).

const calc = new FeeCalculator();
const R = (rands: number) => Math.round(rands * 100);

describe('listPriceFromSellerAsk', () => {
  it('lists the raw ask — the fee is not baked in', () => {
    // R450 at the standard 8%: listed R450, estimated fee R36.
    const m = calc.listPriceFromSellerAsk(R(450), 800);
    expect(m.sellerAsk).toBe(R(450));
    expect(m.commissionZar).toBe(R(36));
    expect(m.listPrice).toBe(R(450));
  });

  it('uses the supplied category rate, not one global percentage', () => {
    // R5,000: optics 7% = R350; camping 8% = R400; accessories 9% = R450.
    expect(
      calc.listPriceFromSellerAsk(
        R(5_000),
        platformFeeRateBpsForCategorySlug('optics--rifle-scopes'),
      ).commissionZar,
    ).toBe(R(350));
    expect(
      calc.listPriceFromSellerAsk(
        R(5_000),
        platformFeeRateBpsForCategorySlug('camping-outdoor--tents'),
      ).commissionZar,
    ).toBe(R(400));
    expect(
      calc.listPriceFromSellerAsk(
        R(5_000),
        platformFeeRateBpsForCategorySlug('shooting-accessories--rifle-bags'),
      ).commissionZar,
    ).toBe(R(450));
  });

  it('leaves the seller whole — the ask is the payout', () => {
    for (const rate of [700, 800, 900]) {
      for (const ask of [R(50), R(450), R(5_000), R(20_000), R(100_000)]) {
        const b = calc.breakdownBuyNow(ask, 0, 0, 1, rate);
        expect(b.sellerPayout).toBe(ask);
        expect(b.commissionZar).toBe(0);
      }
    }
  });

  it('applies the high-value tail for a large item at 9%', () => {
    // R100k: R75k at 9% = R6,750, then R25k at 7% = R1,750; total R8,500.
    expect(calc.listPriceFromSellerAsk(R(100_000), 900).commissionZar).toBe(R(8_500));
    // R150k at 7% stays flat R10,500; at 9% it is R6,750 + R5,250 = R12,000.
    expect(calc.listPriceFromSellerAsk(R(150_000), 700).commissionZar).toBe(R(10_500));
    expect(calc.listPriceFromSellerAsk(R(150_000), 900).commissionZar).toBe(R(12_000));
  });

  it('honours the R10 minimum on a small ask', () => {
    // 7–9% of R50 is below R10, so the floor lifts it to R10.
    for (const rate of [700, 800, 900]) {
      const m = calc.listPriceFromSellerAsk(R(50), rate);
      expect(m.commissionZar).toBe(MIN_COMMISSION_CENTS);
      expect(MIN_COMMISSION_CENTS).toBe(R(10));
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
  it('calculates the Platform Fee last on item + delivery at the category rate', () => {
    const b = calc.breakdownBuyNow(R(450), R(79), R(15), 1, 800);
    expect(b.listingPrice).toBe(R(450));
    // 8% of (R450 + R79 + R15) = R43.52.
    expect(b.processingFee).toBe(4_352);
    expect(b.buyerTotal).toBe(R(450) + R(94) + 4_352);
    expect(b.sellerPayout).toBe(R(450));
  });

  it('charges the fee on the delivery figure the buyer sees', () => {
    const b = calc.breakdownBuyNow(R(450), R(79), R(15), 1, 700);
    expect(b.processingFee).toBe(
      marketplacePlatformFeeCents(
        [{ itemSubtotalCents: R(450), rateBps: 700 }],
        R(79) + R(15),
      ),
    );
  });

  it('never deducts anything from the seller', () => {
    for (const ship of [0, R(79), R(500)]) {
      const b = calc.breakdownBuyNow(R(450), ship, R(15), 1, 900);
      expect(b.sellerPayout).toBe(R(450));
      expect(b.commissionZar).toBe(0);
    }
  });

  it('floors the buyer fee on a tiny hammer/ask and caps it at the base', () => {
    expect(calc.breakdownBuyNow(R(50), 0, 0, 1, 800).processingFee).toBe(
      MIN_COMMISSION_CENTS,
    );
    expect(calc.breakdownBuyNow(R(5), 0, 0, 1, 800).processingFee).toBe(R(5));
  });
});

describe('multi-buy', () => {
  it('charges the category fee once on the line, after quantity', () => {
    const one = calc.breakdownBuyNow(R(450), 0, 0, 1, 700);
    const two = calc.breakdownBuyNow(R(450), 0, 0, 2, 700);
    expect(two.listingPrice).toBe(one.listingPrice * 2);
    // R900 at 7% = R63.
    expect(two.processingFee).toBe(R(63));
  });

  it('pays the seller their ask for every unit', () => {
    const three = calc.breakdownBuyNow(R(450), 0, 0, 3, 900);
    expect(three.sellerPayout).toBe(R(450) * 3);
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
