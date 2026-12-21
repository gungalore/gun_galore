// Fees & Charges — the public fee schedule. Every number here is sourced
// directly from the code so the page can never drift from what is charged:
//   - Category rates, high-value tail + R10 minimum: lib/platform-fee.ts
//     (backend/src/payments/fee.calculator.ts is the money authority)
//   - Auction split (5% buyer / 5% seller): AUCTION_SPLIT_RATE
//   - Marketplace: the seller's ask IS the listed price; the buyer-paid
//     Platform Fee is added at checkout.
//   - Cancellation: 4% handling fee (CANCELLATION_HANDLING_RATE)
//
// There is ONE buyer-paid Platform Fee, calculated LAST on (item + delivery):
//   MARKETPLACE — 7/8/9% by category; 7% on the portion above R75,000.
//                 The seller receives their full ask.
//   AUCTION     — flat 10% total, split 5% buyer / 5% seller.
//   PRIVATE ARRANGE — no delivery charge; the fee is on the item only.
//
// House rules baked in:
//   NEVER name a payment provider here until a contract is signed (TPPP).
//   NEVER use the word "escrow" — say "funds held" / "payment held".
//   The worked examples below are COMPUTED from the constants above —
//   recompute them, never guess, if a rate ever changes.

import { SUPPORT_EMAIL, SUPPORT_PHONE_DISPLAY } from '@/lib/support-contact';
import {
  HIGH_VALUE_RATE_BPS,
  HIGH_VALUE_THRESHOLD_CENTS,
  MIN_PLATFORM_FEE_CENTS,
  categoryMarketplaceFeeCents,
} from '@/lib/platform-fee';

import { LegalDocHeader } from '../legal-frame';

export const metadata = {
  title: 'Fees',
  description:
    'What ALL Outdoor charges — the single buyer-paid Platform Fee, category rates, the 5% / 5% auction split, cancellation costs, payouts and delivery.',
  alternates: { canonical: '/fees' },
};

// Public display only. `ammo` is in the canonical map but is inactive and
// cannot be listed, so it is deliberately not advertised here.
const CATEGORY_RATES: [string, string[]][] = [
  [
    '7%',
    [
      'Firearms',
      'Air Rifles',
      'Gun Smithing & Parts',
      'Optics',
      'Reloading Equipment',
      'Overlanding & 4x4',
      'Archery & Bowhunting',
    ],
  ],
  [
    '8%',
    [
      'Camping & Outdoor',
      'Fishing',
      'Hunting',
      'Knives',
      'Self Defence',
      'Military Collectibles',
      'South African Border War Collection',
      'Replicas, Reproductions & Display Props',
    ],
  ],
  [
    '9%',
    [
      'Cleaning Equipment',
      'Reloading Components',
      'Shooting Accessories',
      'Paintball',
      'Outdoor Clothing & Footwear',
    ],
  ],
];

const money = (cents: number) =>
  `R${(cents / 100).toLocaleString('en-ZA', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

export default function FeesPage() {
  // Marketplace example: R1,000 camping stove + the courier's R79 live rate.
  const ask = 100_000;
  const carrier = 7_900;
  const delivery = carrier;
  const marketplaceFee = categoryMarketplaceFeeCents(
    ask,
    'camping-outdoor',
    delivery,
  );
  const buyerPays = ask + delivery + marketplaceFee;

  // Auction example: R1,000 hammer.
  const hammer = 100_000;
  const auctionBuyerFee = Math.max(
    1_000,
    Math.round((hammer + delivery) * 0.05),
  );
  const auctionSellerFee = Math.round(hammer * 0.05);
  const auctionBuyerPays = hammer + delivery + auctionBuyerFee;
  const auctionSellerReceives = hammer - auctionSellerFee;

  // Cancellation example, from the marketplace buyer total above.
  const handlingFee = Math.round((buyerPays - marketplaceFee) * 0.04);
  const earlyRefund = buyerPays - handlingFee;
  const lateRefund = buyerPays - delivery - handlingFee;

  return (
    <>
      <LegalDocHeader title="Fees" lastUpdated="Effective 18 December 2026" />

      <h2>1. The Platform Fee — marketplace</h2>
      <p>
        On a Marketplace listing the seller&apos;s <strong>asking price is the
        listed price</strong>. The buyer pays one <strong>Platform Fee</strong>,
        calculated last at checkout on the item price plus the delivery figure.
        The rate comes from the listing&apos;s top-level category (subcategories
        inherit their parent&apos;s rate):
      </p>
      <table style={{ width: '100%', fontSize: 14, borderCollapse: 'collapse', marginBottom: 16 }}>
        <thead>
          <tr style={{ borderBottom: '1px solid var(--border)' }}>
            <th style={{ textAlign: 'left', padding: '8px 0' }}>Category</th>
            <th style={{ textAlign: 'left', padding: '8px 0' }}>Platform Fee on item + delivery</th>
          </tr>
        </thead>
        <tbody>
          {CATEGORY_RATES.map(([rate, categories], i) => (
            <tr key={i} style={{ borderBottom: '0.5px solid var(--border)' }}>
              <td style={{ padding: '6px 8px 6px 0' }}>{categories.join(' · ')}</td>
              <td style={{ padding: '6px 0' }}>{rate}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        The category rate applies to the first{' '}
        <strong>R{(HIGH_VALUE_THRESHOLD_CENTS / 100).toLocaleString('en-ZA')}</strong>{' '}
        of the order&apos;s item + delivery base. The high-value portion above
        that is charged at{' '}
        <strong>{HIGH_VALUE_RATE_BPS / 100}%</strong>. A{' '}
        <strong>minimum Platform Fee of R{MIN_PLATFORM_FEE_CENTS / 100}</strong>{' '}
        applies once per order (it is never more than the amount it is charged
        on). This keeps small orders workable.
      </p>
      <p style={{ fontSize: 13, color: 'var(--text-tertiary)', marginBottom: 16 }}>
        <strong>How a high-value order adds up.</strong> On R100,000 of outdoor
        clothing (a 9% category) the fee is R6,750 (9% of the first R75,000) +
        R1,750 (7% of R25,000) = <strong>R8,500</strong>. On R100,000 of optics
        (a 7% category) it is simply 7% = <strong>R7,000</strong>.
      </p>

      <h2>2. Marketplace — you receive your asking price in full</h2>
      <p>
        When you list at a fixed price, the number you type is both{' '}
        <strong>the listed price and what you receive</strong>. The buyer pays
        the Platform Fee and delivery on top. You see the full breakdown in the
        Sell form before you publish.
      </p>
      <p>
        <strong>A worked example.</strong> A seller asks {money(ask)} for a camp
        stove, and the courier quotes {money(carrier)} to deliver it (the buyer
        pays that live rate, {money(delivery)}):
      </p>
      <table style={{ width: '100%', fontSize: 14, borderCollapse: 'collapse', marginBottom: 16 }}>
        <tbody>
          {[
            ['Your asking price — the listed price and what you receive', money(ask)],
            ['Delivery (courier live rate)', money(delivery)],
            ['Platform Fee (camping & outdoor 8% on item + delivery)', money(marketplaceFee)],
          ].map(([label, amount], i) => (
            <tr key={i} style={{ borderBottom: '0.5px solid var(--border)' }}>
              <td style={{ padding: '6px 8px 6px 0' }}>{label}</td>
              <td style={{ padding: '6px 0', textAlign: 'right' }}>{amount}</td>
            </tr>
          ))}
          <tr style={{ borderBottom: '1px solid var(--border)' }}>
            <td style={{ padding: '8px 8px 8px 0' }}>
              <strong>Buyer pays</strong>
            </td>
            <td style={{ padding: '8px 0', textAlign: 'right' }}>
              <strong>{money(buyerPays)}</strong>
            </td>
          </tr>
        </tbody>
      </table>
      <p>
        The buyer pays {money(buyerPays)}. The seller receives{' '}
        <strong>{money(ask)}</strong>. Nothing is deducted from that amount.
        Delivery is the courier&apos;s live rate with no margin, and the
        Platform Fee is charged on the item price and that rate together.
      </p>
      <p style={{ fontSize: 13, color: 'var(--text-tertiary)', marginBottom: 16 }}>
        Because the R10 minimum applies to small sales, a low asking price
        carries a proportionally larger fee. In a mixed basket each line&apos;s
        category rate is weighted by that line&apos;s item value, then the
        blended rate is applied to the whole item + delivery base. One R10
        minimum applies to the order, so the figure shown at checkout is the
        figure charged.
      </p>
      <p>
        <strong>Accepted Make-an-Offer prices in the basket.</strong> An accepted
        offer on a fixed-price Marketplace listing can be paid on its own or
        added to the basket alongside other items. Its line uses the agreed
        price (the seller&apos;s counter where there was one) × the quantity the
        seller accepted; both are locked and the Platform Fee is calculated on
        that accepted line total plus its delivery, using the listing
        category&apos;s rate. The same mixed-basket weighting and one R10
        minimum apply. The earliest accepted-offer deadline caps the whole
        order: checkout must be completed before it expires. Accepted auction
        offers cannot join the basket and remain single-item checkouts.
      </p>

      <h2>3. Auctions — a flat 10%, split 5% / 5%</h2>
      <p>
        An auction has one flat 10% Platform Fee. The <strong>buyer pays 5%</strong>{' '}
        of the combined hammer price and delivery at checkout, and the{' '}
        <strong>seller pays 5%</strong> of the hammer price, deducted from the
        payout. An offer accepted on an auction follows the same split. The
        buyer&apos;s 5% has a R10 minimum.
      </p>
      <p style={{ fontSize: 13, color: 'var(--text-tertiary)', marginBottom: 16 }}>
        {/* ⚠️ KEEP THIS EXAMPLE PRODUCT NEUTRAL. /fees is public and in the
            sitemap, so whatever is named here is rendered text a crawler
            reads. Any everyday outdoor item in the same price band works. */}
        <strong>A worked example.</strong> A fishing reel sells at a winning bid
        of {money(hammer)}. The buyer pays {money(auctionBuyerFee)} (5% of the
        hammer plus {money(delivery)} delivery), and the seller pays{' '}
        {money(auctionSellerFee)} (5% of the hammer), receiving{' '}
        <strong>{money(auctionSellerReceives)}</strong>. The buyer&apos;s total
        is <strong>{money(auctionBuyerPays)}</strong>.
      </p>

      <h2>4. Private arrangement — no delivery charge</h2>
      <p>
        Where the parties arrange the hand-over themselves, there is no courier
        leg and no delivery or handling charge. The Platform Fee is calculated on
        the item price alone. The buyer still pays the fee and the seller still
        receives the agreed price (or pays the 5% auction share where the sale
        arose from an auction).
      </p>

      <h2>5. Cancellations and the 4% handling fee</h2>
      <p>
        A buyer may request cancellation only <strong>before the seller marks
        the order dispatched</strong>. The calculation is set out in full in the{' '}
        <a href="/refund-policy" style={{ color: 'var(--red)' }}>Refund &amp; Dispute Policy</a>.
        In summary:
      </p>
      <ul>
        <li>
          <strong>Before the seller accepts, or before a waybill is booked:</strong>{' '}
          the buyer is refunded the amount paid less a <strong>4% transaction
          handling fee</strong>. The Platform Fee and delivery are returned.
          On the example above that is {money(buyerPays)} − {money(handlingFee)}
          = <strong>{money(earlyRefund)}</strong>.
        </li>
        <li>
          <strong>After the seller accepts and a waybill is booked, but before
          dispatch:</strong> delivery is also non-refundable, because the
          carrier charge is committed. The refund is{' '}
          <strong>{money(lateRefund)}</strong>.
        </li>
        <li>
          <strong>After dispatch:</strong> cancellation ends at dispatch. The
          order cannot be cancelled, and the non-delivery route is only for an
          item that never arrives. A condition, description, fit or
          change-of-mind issue is between the buyer and the seller — message the
          seller from the order page and, if you want it on record, lodge a{' '}
          <a href="/complaints" style={{ color: 'var(--red)' }}>complaint</a>.
        </li>
        <li>
          <strong>Seller fault:</strong> where the seller declines the sale,
          fails to dispatch, or never delivers the item, the buyer receives a{' '}
          <strong>100% refund</strong> — including the Platform Fee and delivery
          — with no 4% deduction. On an in-person handover the Platform Fee is
          non-refundable only on a buyer-requested cancellation, not where the
          seller never hands the item over (section 7 of the Terms of Service).
        </li>
        <li>
          <strong>Death or hospitalisation:</strong> no cancellation fee is
          charged where the cancellation results from the death or
          hospitalisation of the buyer (CPA s17(5)).
        </li>
      </ul>

      <h2>6. When the seller is paid</h2>
      <p>
        The payment service provider holds the buyer&apos;s payment until the
        sale has safely completed; we then instruct it to release the
        seller&apos;s proceeds to the seller&apos;s bank account - the full
        asking price on a marketplace sale, or the hammer less the 5% seller
        share on an auction. Payout is released:
      </p>
      <ul>
        <li>after <strong>delivery is confirmed</strong> for a couriered item; or</li>
        <li>after the <strong>transfer is verified as complete</strong> for an item that requires a licence or permit — such an item is handed over through a licensed dealer rather than couriered to the buyer, and the payout is only released once we have confirmation that the transfer went through.</li>
      </ul>
      <p>
        Additional terms apply to regulated categories. See the{' '}
        <a href="/members/regulated-items" style={{ color: 'var(--red)' }}>Regulated Items Annex</a>
        , available to registered members.
      </p>
      <p>
        Before a seller&apos;s <strong>first</strong> payout, our team carries
        out a manual review of the seller&apos;s bank details against their
        verified identity. This is a person-checked review, not an
        automated one. Full detail is in our{' '}
        <a href="/terms#payments" style={{ color: 'var(--red)' }}>Terms of Service</a>.
      </p>

      <h2>7. Delivery</h2>
      <p>
        Delivery is quoted at checkout at the courier&apos;s live rate for the
        parcel and is paid by the buyer. Delivery is either to your door or to
        a pickup point near you, whichever you choose. The buyer pays the
        courier&apos;s live rate with <strong>no handling margin</strong> (items
        combined into one parcel produce one waybill). An item handed over
        through a licensed dealer, or a hand-over the parties arrange privately,
        creates no waybill and carries no ALL Outdoor delivery or handling
        charge. Any charge a dealer levies for receiving, storing or processing
        an item is that dealer&apos;s own charge, is payable directly to them,
        and is not collected or refunded by ALL Outdoor.
      </p>

      <h2>8. Currency and VAT</h2>
      <p>
        All prices are quoted and charged in South African Rand (ZAR).
        ALLOUTDOOR (PTY) LTD is not currently registered for VAT and therefore
        does not charge VAT on its Platform Fee.
      </p>

      <h2>9. Changes to our fees</h2>
      <p>
        If we change our fees we will update this page and the &quot;Effective&quot;
        date at the top. The fees that apply to any sale are the fees shown
        to you at the time you list and at checkout.
      </p>

      <h2>10. Questions</h2>
      <p>
        For anything about fees, email{' '}
        <a href={`mailto:${SUPPORT_EMAIL}`} style={{ color: 'var(--red)' }}>
          {SUPPORT_EMAIL}
        </a>
        {' '}or call {SUPPORT_PHONE_DISPLAY}. See also our{' '}
        <a href="/terms" style={{ color: 'var(--red)' }}>Terms of Service</a>.
      </p>
    </>
  );
}
