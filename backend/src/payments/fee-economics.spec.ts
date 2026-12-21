// Pricing guardrails for the 2026-12 category card.
//
// The Platform Fee is the only marketplace income on a sale, while the buyer's
// whole payment (items + delivery + that fee) is what the gateways charge on.
// These are deliberately ESTIMATES, not a second billing calculation: before
// launch the operator reconciles them with a real settlement statement.
//
//   Peach VAT-inclusive: (R1.50 + 0.1% × T) × 1.15 = R1.725 + 0.115% × T
//   ABSA  VAT-inclusive: 2.5% × T × 1.15 = 2.875% × T
//   Estimated cost on T: 2.99% × T + R1.725
const ESTIMATED_VARIABLE_COST_RATE = 0.0299;
const ESTIMATED_FIXED_COST_CENTS = 172.5; // R1.725

import {
  FeeCalculator,
  MIN_COMMISSION_CENTS,
  marketplacePlatformFeeCents,
} from './fee.calculator';

const R = (rands: number) => Math.round(rands * 100);

function estimatedPaymentCostCents(buyerTotalCents: number): number {
  return buyerTotalCents * ESTIMATED_VARIABLE_COST_RATE + ESTIMATED_FIXED_COST_CENTS;
}

describe('category fee card — contribution after estimated payment costs', () => {
  const fees = new FeeCalculator();

  const cases: Array<{
    label: string;
    rateBps: number;
    itemRands: number;
    feeRands: number;
    costRands: number;
    contributionRands: number;
  }> = [
    {
      label: '7% standard base R1,000',
      rateBps: 700,
      itemRands: 1_000,
      feeRands: 70,
      costRands: 33.72,
      contributionRands: 36.28,
    },
    {
      label: '8% standard base R1,000',
      rateBps: 800,
      itemRands: 1_000,
      feeRands: 80,
      costRands: 34.02,
      contributionRands: 45.98,
    },
    {
      label: '9% standard base R1,000',
      rateBps: 900,
      itemRands: 1_000,
      feeRands: 90,
      costRands: 34.32,
      contributionRands: 55.68,
    },
    {
      label: '7% firearm-scale R30,000',
      rateBps: 700,
      itemRands: 30_000,
      feeRands: 2_100,
      costRands: 961.52,
      contributionRands: 1_138.49,
    },
    {
      label: '8% core-range R30,000',
      rateBps: 800,
      itemRands: 30_000,
      feeRands: 2_400,
      costRands: 970.49,
      contributionRands: 1_429.52,
    },
    {
      label: '9% accessories/apparel R30,000',
      rateBps: 900,
      itemRands: 30_000,
      feeRands: 2_700,
      costRands: 979.46,
      contributionRands: 1_720.55,
    },
    {
      label: '8% high-value R100,000 (7% tail above R75,000)',
      rateBps: 800,
      itemRands: 100_000,
      feeRands: 7_750,
      costRands: 3_223.45,
      contributionRands: 4_526.55,
    },
    {
      label: '9% high-value R100,000 (7% tail above R75,000)',
      rateBps: 900,
      itemRands: 100_000,
      feeRands: 8_500,
      costRands: 3_245.88,
      contributionRands: 5_254.13,
    },
  ];

  for (const c of cases) {
    it(`${c.label}: fee R${c.feeRands}, cost ≈ R${c.costRands}, contribution ≈ R${c.contributionRands}`, () => {
      const fee = marketplacePlatformFeeCents([
        { itemSubtotalCents: R(c.itemRands), rateBps: c.rateBps },
      ]);
      const total = R(c.itemRands) + fee;
      const cost = estimatedPaymentCostCents(total);
      const contribution = fee - cost;

      expect(fee).toBe(R(c.feeRands));
      expect(cost / 100).toBeCloseTo(c.costRands, 1);
      expect(contribution / 100).toBeCloseTo(c.contributionRands, 1);
      expect(contribution).toBeGreaterThan(0);
    });
  }

  it('the R10 minimum still covers the fixed payment cost on a R100 base', () => {
    for (const rateBps of [700, 800, 900]) {
      const fee = marketplacePlatformFeeCents([
        { itemSubtotalCents: R(100), rateBps },
      ]);
      expect(fee).toBe(MIN_COMMISSION_CENTS);
      const total = R(100) + fee;
      const cost = estimatedPaymentCostCents(total);
      expect(fee - cost).toBeCloseTo(498.6, 1); // cents, about R4.99
    }
  });

  it('keeps a positive contribution at the lowest rate across representative prices', () => {
    for (const itemRands of [50, 100, 200, 500, 1_000, 5_000, 30_000, 250_000]) {
      const fee = fees.calculateMarketplaceFee([
        { itemSubtotalCents: R(itemRands), rateBps: 700 },
      ]);
      const cost = estimatedPaymentCostCents(R(itemRands) + fee);
      expect(fee - cost).toBeGreaterThan(0);
    }
  });

  it('adds 15% VAT to both gateway fees before comparing with the fee income', () => {
    // Sanity-check the constants above against the more explicit per-provider
    // arithmetic at a R1,000 gross payment.
    const T = R(1_000);
    const peach = (150 + 0.001 * T) * 1.15; // cents incl VAT
    const absa = 0.025 * T * 1.15;
    expect(peach + absa).toBeCloseTo(
      ESTIMATED_VARIABLE_COST_RATE * T + ESTIMATED_FIXED_COST_CENTS,
      6,
    );
  });
});
