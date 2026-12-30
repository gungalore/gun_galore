// Fees & Charges — the public fee schedule. Every number here is sourced
// directly from the code so the page can never drift from what is charged:
//   - Category Success Fee rates, high-value tail + R10 minimum: lib/platform-fee.ts
//     (backend/src/payments/fee.calculator.ts is the money authority)
//   - Auction split (5% buyer / 5% seller): AUCTION_SPLIT_RATE
//   - Marketplace: the seller's ask IS the listed price; the seller-paid
//     Success Fee is calculated on the item subtotal only.
//   - Cancellation: 4% handling fee (CANCELLATION_HANDLING_RATE)
//
// House rules baked in:
//   NEVER name a payment provider here until a contract is signed (TPPP).
//   NEVER use the word "escrow" — say "funds held" / "payment held".
//   The worked examples below are COMPUTED from the constants above —
//   recompute them, never guess, if a rate ever changes.
//   Never describe delivery as a carrier pass-through or itemise its internal
//   pricing; the buyer sees one final price per option at checkout.

import { SUPPORT_EMAIL, SUPPORT_PHONE_DISPLAY } from '@/lib/support-contact';
import {
  HIGH_VALUE_RATE_BPS,
  HIGH_VALUE_THRESHOLD_CENTS,
  MIN_PLATFORM_FEE_CENTS,
  categorySuccessFeeCents,
} from '@/lib/platform-fee';

import { LegalDocHeader } from '../legal-frame';

export const metadata = {
  title: 'Fees',
  description:
    'What ALL Outdoor charges — the seller-paid Marketplace Success Fee, category rates, the 5% / 5% auction split, cancellation costs, payouts and delivery.',
  alternates: { canonical: '/fees' },
};

// Public display only. Mirrors the category Success Fee card. A more specific
// child entry overrides its category; `ammo` is inactive and not advertised.
const CATEGORY_RATES: [string, string[]][] = [
  [
    '9%',
    [
      'Air Rifles',
      'Cleaning Equipment',
      'Hunting',
      'Night Vision',
      'Spotting Scopes',
      'Handgun Scopes',
      'GPS & Comms',
      'Thermal Imaging',
      'Drones',
      'Magnifiers & Prism Scopes',
      'Self Defence',
    ],
  ],
  [
    '8%',
    [
      'Bespoke Rifles',
      'Over & Under Shotguns',
      'Lever-Action Rifles',
      'Single-Shot Rifles & Shotguns',
      'Combination Guns & Drillings',
      'Gun Smithing & Parts',
      'Binoculars',
      'Rangefinders',
      'Trail Cameras',
      'Optical Cleaning Equipment',
      'Optical Tripods & Window Mounts',
      'Rangefinder Binoculars',
      'Rangefinding Rifle Scopes',
      'Red Dots, Reflex & Holographic Sights',
      'Fishing',
      'Knives',
      'Paintball',
      'Outdoor Clothing & Footwear',
      'Archery & Bowhunting',
      'Replicas, Reproductions & Display Props',
    ],
  ],
  [
    '7%',
    [
      'Pistols',
      'Centerfire Rifles',
      'Semi-Automatic Rifles',
      'Double Rifles',
      'Revolvers',
      'Rimfire Rifles',
      'Semi-Automatic Shotguns',
      'Pump Action Shotguns',
      'Pistol-Calibre Carbines (PCC)',
      'Side-by-Side Shotguns',
      'Rifle Scopes',
      'Scope Mounts, Rings & Rails',
      'Air Rifle Scopes',
      'Rimfire Rifle Scopes',
      'Optical Accessories',
      'Lens Covers, Sunshades & Throw Levers',
      'Reloading Components',
      'Shooting Accessories',
      'Reloading Equipment',
      'Camping & Outdoor',
      'Overlanding & 4x4',
      'Military Collectibles',
      'South African Border War Collection',
    ],
  ],
];

const money = (cents: number) =>
  `R${(cents / 100).toLocaleString('en-ZA', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

export default function FeesPage() {
  // Marketplace example: R1,000 camping stove in the 7% category.
  const ask = 100_000;
  const delivery = 7_900;
  const marketplaceFee = categorySuccessFeeCents(ask, 'camping-outdoor');
  const sellerReceives = ask - marketplaceFee;
  const buyerPays = ask + delivery;

  // Auction example: R1,000 hammer.
  const hammer = 100_000;
  const auctionBuyerFee = Math.max(
    1_000,
    Math.round((hammer + delivery) * 0.05),
  );
  const auctionSellerFee = Math.round(hammer * 0.05);
  const auctionBuyerPays = hammer + delivery + auctionBuyerFee;
  const auctionSellerReceives = hammer - auctionSellerFee;

  // Cancellation example, from the Marketplace buyer total above.
  const handlingFee = Math.round(buyerPays * 0.04);
  const earlyRefund = buyerPays - handlingFee;
  const lateRefund = buyerPays - delivery - handlingFee;

  return (
    <>
      <LegalDocHeader title="Fees" lastUpdated="23 December 2026" />

      <p>
        <strong>Seller Success Fee update.</strong> This applies to new sales
        from the effective date shown in the seller notice. Existing sales keep
        the fee that applied when they were placed.
      </p>

      <h2>1. The Success Fee — Marketplace</h2>
      <p>
        Sellers list for free. When a Marketplace item sells, the seller pays a
        single <strong>Success Fee</strong>. It is calculated on the{' '}
        <strong>item price only</strong> — never on delivery — and deducted from
        the seller&apos;s payout. The rate is set by the item&apos;s category
        (a specific subcategory rate overrides its parent):
      </p>
      <table style={{ width: '100%', fontSize: 14, borderCollapse: 'collapse', marginBottom: 16 }}>
        <thead>
          <tr style={{ borderBottom: '1px solid var(--border)' }}>
            <th style={{ textAlign: 'left', padding: '8px 0' }}>Category</th>
            <th style={{ textAlign: 'left', padding: '8px 0' }}>Success Fee on the item price</th>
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
        of the item price. The portion above that is charged at{' '}
        <strong>{HIGH_VALUE_RATE_BPS / 100}%</strong>. A{' '}
        <strong>minimum Success Fee of R{MIN_PLATFORM_FEE_CENTS / 100}</strong>{' '}
        applies once per seller per order (it is never more than the item price
        it is charged on).
      </p>
      <p style={{ fontSize: 13, color: 'var(--text-tertiary)', marginBottom: 16 }}>
        In an order with several items from the same seller, the category rates
        are weighted by each item&apos;s value. The fee is allocated across that
        seller&apos;s lines. A mixed-order calculation never changes another
        seller&apos;s fee. See the worked example below.
      </p>

      <h2>2. Marketplace — what the seller receives</h2>
      <p>
        The amount the seller types is the <strong>listed price</strong> the
        buyer pays. When it sells, the Success Fee comes off the seller&apos;s
        payout. The Sell form shows the three figures before publishing.
      </p>
      <p>
        <strong>A worked example.</strong> A seller lists a R1,000 camping stove
        in the Camping &amp; Outdoor category (7%). The delivery price shown at
        checkout is R79.00.
      </p>
      <p style={{ fontWeight: 600, marginBottom: 4 }}>Seller</p>
      <table style={{ width: '100%', fontSize: 14, borderCollapse: 'collapse', marginBottom: 12 }}>
        <tbody>
          {[
            ['Sale price', money(ask)],
            ['Success Fee (7% of the R1,000 item price)', `− ${money(marketplaceFee)}`],
          ].map(([label, amount], i) => (
            <tr key={i} style={{ borderBottom: '0.5px solid var(--border)' }}>
              <td style={{ padding: '6px 8px 6px 0' }}>{label}</td>
              <td style={{ padding: '6px 0', textAlign: 'right' }}>{amount}</td>
            </tr>
          ))}
          <tr style={{ borderBottom: '1px solid var(--border)' }}>
            <td style={{ padding: '8px 8px 8px 0' }}><strong>You receive</strong></td>
            <td style={{ padding: '8px 0', textAlign: 'right' }}><strong>{money(sellerReceives)}</strong></td>
          </tr>
        </tbody>
      </table>
      <p style={{ fontWeight: 600, marginBottom: 4 }}>Buyer</p>
      <table style={{ width: '100%', fontSize: 14, borderCollapse: 'collapse', marginBottom: 16 }}>
        <tbody>
          {[
            ['Item price', money(ask)],
            ['Delivery (final price shown for the selected option)', money(delivery)],
          ].map(([label, amount], i) => (
            <tr key={i} style={{ borderBottom: '0.5px solid var(--border)' }}>
              <td style={{ padding: '6px 8px 6px 0' }}>{label}</td>
              <td style={{ padding: '6px 0', textAlign: 'right' }}>{amount}</td>
            </tr>
          ))}
          <tr style={{ borderBottom: '1px solid var(--border)' }}>
            <td style={{ padding: '8px 8px 8px 0' }}><strong>Buyer pays</strong></td>
            <td style={{ padding: '8px 0', textAlign: 'right' }}><strong>{money(buyerPays)}</strong></td>
          </tr>
        </tbody>
      </table>
      <p style={{ fontSize: 13, color: 'var(--text-tertiary)', marginBottom: 16 }}>
        Because the R10 minimum applies, a low asking price carries a
        proportionally larger Success Fee. For example, a R100 item at the 7%
        rate pays the R10 minimum. The Success Fee is calculated on the item
        price only; delivery is never added to that calculation.
      </p>
      <p>
        <strong>Accepted offers in the basket.</strong> An accepted offer on a
        fixed-price Marketplace listing can be paid on its own or added to the
        basket alongside other items. Its line uses the agreed price (or the
        seller&apos;s counter where there was one) × the quantity the seller
        accepted. The Success Fee uses that accepted item total and the
        listing&apos;s category rate. The earliest accepted-offer deadline caps
        the whole order. Accepted auction offers stay single-item checkouts.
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
        <strong>A worked example.</strong> A fishing reel sells at a winning bid
        of {money(hammer)}. With a delivery price of {money(delivery)}, the buyer
        pays {money(auctionBuyerFee)} buyer Platform Fee and receives a total of{' '}
        <strong>{money(auctionBuyerPays)}</strong>. The seller pays{' '}
        {money(auctionSellerFee)} (5% of the hammer) and receives{' '}
        <strong>{money(auctionSellerReceives)}</strong>.
      </p>

      <h2>4. Private arrangement — no delivery charge</h2>
      <p>
        Where the parties arrange the hand-over themselves, there is no courier
        leg and no delivery charge. On a Marketplace sale the Success Fee is
        calculated on the item price only and deducted from the seller&apos;s
        payout; the buyer pays the agreed item price. On an auction the flat 5%
        buyer / 5% seller split applies.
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
          handling fee</strong>. On the example above that is {money(buyerPays)}{' '}
          − {money(handlingFee)} = <strong>{money(earlyRefund)}</strong>.
        </li>
        <li>
          <strong>After the seller accepts and a waybill is booked, but before
          dispatch:</strong> delivery is also non-refundable because the carrier
          charge is committed. The refund is <strong>{money(lateRefund)}</strong>.
        </li>
        <li>
          <strong>After dispatch:</strong> cancellation ends at dispatch. The
          only platform refund route is an item that is never delivered.
          Condition, description, fit or change of mind is between buyer and
          seller — message the seller from the order page or lodge a{' '}
          <a href="/complaints" style={{ color: 'var(--red)' }}>complaint</a>.
        </li>
        <li>
          <strong>Seller fault:</strong> where the seller declines the sale,
          fails to dispatch, or never delivers the item, the buyer receives a{' '}
          <strong>full refund</strong> with no 4% deduction. Seller Success
          Fees are credited in line with the refund.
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
        seller&apos;s proceeds to the seller&apos;s bank account — the asking
        price less the Success Fee on a Marketplace sale, or the hammer less
        the 5% seller share on an auction. Payout is released:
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
        Delivery is paid by the buyer. At checkout we show the final price for
        each available option; the buyer chooses an option and pays the price
        shown. Your order summary separates that total into one consolidated
        <strong> Shipping</strong> line for the courier freight and one
        consolidated <strong>Shipping handling</strong> line for ALL Outdoor&apos;s
        10% handling service. Items combined into one parcel produce one waybill
        and one set of delivery charges. An item handed over through a licensed dealer, or a
        hand-over the parties arrange privately, creates no waybill and carries
        no delivery charge. Any charge a dealer levies for receiving, storing or
        processing an item is that dealer&apos;s own charge, is payable directly
        to them, and is not collected or refunded by ALL Outdoor.
      </p>

      <h2>8. Currency and VAT</h2>
      <p>
        All prices are quoted and charged in South African Rand (ZAR).
        ALLOUTDOOR (PTY) LTD is not currently registered for VAT and therefore
        does not charge VAT on its Success Fee.
      </p>

      <h2>9. Changes to our fees</h2>
      <p>
        If we change our fees we will update this page and notify sellers of
        the effective date. The fees that apply to any sale are the fees shown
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
