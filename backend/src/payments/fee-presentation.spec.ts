import { FeeModel } from '@prisma/client';
import {
  FeeCalculator,
  marketplacePlatformFeeCents,
} from './fee.calculator';
import {
  buyerBreakdown,
  feeModelFor,
  sellerBreakdown,
  type FeeFacts,
} from './fee-presentation';

// ────────────────────────────────────────────────────────────────────
// HOW A SALE'S MONEY IS SHOWN.
//
// New Marketplace sales are seller-paid Success Fee rows: the buyer pays
// item + delivery and the seller's payout is item − Success Fee. Historical
// BUYNOW_MARKUP rows keep their buyer-paid Platform Fee presentation, and
// auctions keep their 5% / 5% split.
// ────────────────────────────────────────────────────────────────────

const fees = new FeeCalculator();
const SHIP = 7_744;
const HANDLING = 774;

/** Historical buyer-paid Marketplace row, constructed from the old formula. */
function legacyBuyerFacts(askCents = 45_000, quantity = 1): FeeFacts {
  const listingPrice = askCents * quantity;
  const oldFee = marketplacePlatformFeeCents(
    [{ itemSubtotalCents: listingPrice, rateBps: 800 }],
    SHIP + HANDLING,
  );
  return {
    feeModel: FeeModel.BUYNOW_MARKUP,
    listingPrice,
    shippingCost: SHIP,
    shippingHandlingCents: HANDLING,
    commissionZar: 0,
    processingFee: oldFee,
    buyerTotal: listingPrice + SHIP + HANDLING + oldFee,
    sellerPayout: listingPrice,
    passFeeToBuyer: true,
  };
}

/** New Marketplace sale: seller pays the Success Fee on the item only. */
function successFacts(askCents = 45_000, quantity = 1): FeeFacts {
  const b = fees.breakdownBuyNow(askCents, SHIP, HANDLING, quantity, 800);
  return {
    feeModel: FeeModel.SELLER_DEDUCT,
    listingPrice: b.listingPrice,
    shippingCost: b.shippingCost,
    shippingHandlingCents: b.shippingHandlingCents,
    commissionZar: b.commissionZar,
    processingFee: b.processingFee,
    buyerTotal: b.buyerTotal,
    sellerPayout: b.sellerPayout,
    passFeeToBuyer: false,
  };
}

function auctionFacts(hammerCents = 45_000): FeeFacts {
  const b = fees.breakdownAuction(hammerCents, SHIP, HANDLING);
  return {
    feeModel: FeeModel.SELLER_DEDUCT,
    listingPrice: b.listingPrice,
    shippingCost: b.shippingCost,
    shippingHandlingCents: b.shippingHandlingCents,
    commissionZar: b.commissionZar,
    processingFee: b.processingFee,
    buyerTotal: b.buyerTotal,
    sellerPayout: b.sellerPayout,
    passFeeToBuyer: true,
  };
}

const labels = (ls: { label: string }[]) => ls.map((l) => l.label);
const total = (ls: { cents: number }[]) => ls.reduce((t, l) => t + l.cents, 0);

describe('what the buyer is shown', () => {
  it('foots exactly for new, legacy and auction rows', () => {
    for (const f of [
      successFacts(),
      successFacts(45_000, 3),
      successFacts(5_000),
      legacyBuyerFacts(),
      auctionFacts(45_000),
      auctionFacts(2_500_000),
    ]) {
      const b = buyerBreakdown(f);
      expect(b.balances).toBe(true);
      expect(total(b.lines)).toBe(b.total);
      expect(b.total).toBe(f.buyerTotal);
    }
  });

  it('shows no Marketplace fee to the buyer; legacy buyers and auctions keep theirs', () => {
    const fresh = buyerBreakdown(successFacts());
    expect(labels(fresh.lines)).toEqual(['Item price', 'Delivery']);

    const legacy = buyerBreakdown(legacyBuyerFacts());
    expect(labels(legacy.lines)).toContain('Platform Fee');

    const auction = buyerBreakdown(auctionFacts());
    expect(labels(auction.lines)).toContain('Platform Fee');
    expect(labels(auction.lines)).not.toContain('Buyer Protection Fee');
  });

  it('shows delivery as ONE figure, never splitting out our margin', () => {
    const f = successFacts();
    const b = buyerBreakdown(f);
    expect(labels(b.lines)).not.toContain('Handling');
    const delivery = b.lines.find((l) => l.label === 'Delivery');
    expect(delivery?.cents).toBe(f.shippingCost + f.shippingHandlingCents);
  });

  it('drops the delivery line entirely when there is none', () => {
    const f = successFacts();
    f.shippingCost = 0;
    f.shippingHandlingCents = 0;
    f.buyerTotal = f.listingPrice;
    const b = buyerBreakdown(f);
    expect(labels(b.lines)).toEqual(['Item price']);
    expect(b.balances).toBe(true);
  });
});

describe('what the seller is shown', () => {
  it('shows the Success Fee deduction on a new Marketplace sale', () => {
    const f = successFacts();
    const s = sellerBreakdown(f);
    expect(labels(s.deductions)).toEqual(['Success Fee']);
    expect(s.deductions[0].cents).toBe(f.commissionZar);
    expect(s.net).toBe(f.sellerPayout);
    expect(s.balances).toBe(true);
    expect(s.note).toBe('Our Success Fee comes off the sale price.');
    expect(s.note).not.toContain('full asking price');
  });

  it('keeps historical buyer-paid Marketplace rows free of seller deductions', () => {
    const f = legacyBuyerFacts();
    const s = sellerBreakdown(f);
    expect(s.deductions).toEqual([]);
    expect(s.gross).toBe(f.listingPrice);
    expect(s.net).toBe(f.sellerPayout);
    expect(s.balances).toBe(true);
    expect(s.note).toContain('full asking price');
  });

  it('keeps the auction seller deduction labelled Platform Fee', () => {
    const f = auctionFacts();
    const s = sellerBreakdown(f);
    expect(labels(s.deductions)).toEqual(['Platform Fee']);
    expect(s.deductions[0].cents).toBe(f.commissionZar);
    expect(s.net).toBe(f.sellerPayout);
    expect(s.balances).toBe(true);
  });

  it('foots for every seller-paid row across the price range', () => {
    for (const f of [
      successFacts(5_000),
      successFacts(45_000),
      successFacts(2_500_000),
      auctionFacts(5_000),
      auctionFacts(45_000),
      auctionFacts(2_500_000),
    ]) {
      const s = sellerBreakdown(f);
      expect(s.balances).toBe(true);
      expect(s.gross - total(s.deductions)).toBe(s.net);
    }
  });

  it('answers a row with no seller side instead of failing the invariant', () => {
    const f = { ...auctionFacts(), commissionZar: 0, sellerPayout: 0 };
    const s = sellerBreakdown(f);
    expect(s.net).toBe(0);
    expect(s.balances).toBe(true);
    expect(s.note).toBe('This sale has no seller payout.');
  });

  it('handles the auction commission swallowing a tiny sale whole', () => {
    const f = auctionFacts(800);
    const s = sellerBreakdown(f);
    expect(s.balances).toBe(true);
    expect(s.note).not.toBe('This sale has no seller payout.');
  });
});

describe('choosing the model', () => {
  it('records every new sale as seller-deducted; legacy rows keep their stored snapshot', () => {
    expect(feeModelFor({ isExperience: false, isMarkedUpBuyNow: true })).toBe(
      FeeModel.SELLER_DEDUCT,
    );
    expect(feeModelFor({ isExperience: false, isMarkedUpBuyNow: false })).toBe(
      FeeModel.SELLER_DEDUCT,
    );
    expect(feeModelFor({ isExperience: true, isMarkedUpBuyNow: true })).toBe(
      FeeModel.SELLER_DEDUCT,
    );
  });
});
