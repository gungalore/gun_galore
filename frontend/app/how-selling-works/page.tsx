import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'How selling works',
  // Three selling modes. The count is stated in three places (here, the
  // intro line, and the sell-flow HelpTip on /listings/new) — keep them in
  // step.
  description:
    'The three ways to sell on ALL Outdoor — Marketplace, Auction and Take a Shot — what each is, who it suits and how it works.',
  alternates: { canonical: '/how-selling-works' },
};

// Keep this copy in sync with the SELL_MODES cards on /listings/new.
// NOTE: never the word "escrow", and never advertise funds-holding — we
// present as an online store. Phrase mechanics as when the seller is PAID.
const MODES: {
  name: string;
  tagline: string;
  bestFor: string[];
  how: string[];
}[] = [
  {
    name: 'Marketplace',
    tagline: 'A fixed price — the fastest, cleanest way to sell.',
    bestFor: [
      'Everyday gear with a known, fair market price',
      'When you just want it sold without waiting',
      'Selling several identical units (set a quantity and the listing stays live until they all sell)',
    ],
    how: [
      'You set one price — that is both the listed price and what you RECEIVE. The buyer pays the Platform Fee on top at checkout, so nothing is deducted from your payout. The buyer’s rate depends on the category: 7% for high-value equipment such as firearms and optics, 8% for core outdoor gear and 9% for clothing and accessories, with one R10 minimum.',
      'The buyer taps Buy and pays the listed price, plus the Platform Fee and delivery — no waiting, no negotiation.',
      'You are paid out once the buyer confirms delivery, or automatically 48 hours after delivery if no issue is raised.',
      'List more than one unit by setting the quantity; the listing stays up until every unit is sold.',
    ],
  },
  {
    name: 'Auction',
    tagline: 'Let buyers compete and bid the price up.',
    bestFor: [
      'Rare, collectible or high-demand items',
      "When you're not sure how high the price could go",
      'When you want a deadline that creates urgency',
    ],
    how: [
      'You set a reserve and a duration. The opening bid is set automatically at 30% below your reserve, and buyers bid up from there.',
      'The reserve is hidden from bidders — the item only sells if bidding reaches it. Longer runs need a higher reserve (3 days from R2,500 up to 14 days from R10,000), and a high reserve can always choose a shorter run.',
      'Bids in the final 2 minutes extend the end time by 2 minutes, so nobody wins by sniping at the last second.',
      'Because the bidding sets the price, the winning bid is the sale price. Our Platform Fee is a flat 10%, split 5% / 5%: the buyer pays 5% of the hammer plus delivery at checkout, and you pay 5% of the hammer from your payout.',
    ],
  },
  {
    name: 'Take a Shot',
    tagline: 'Buyers name their price; you decide.',
    bestFor: [
      "Items that are hard to price, or where you're open to offers",
      'When you want to test what buyers will actually pay',
      'When negotiation suits you better than a fixed price',
    ],
    how: [
      'Buyers send you an offer. You can accept, decline, or counter once.',
      'Set an optional hidden auto-accept price — offers at or above it are flagged to you for one-tap confirmation. Declining any offer needs a reason and records a strike (genuine buyer concerns go to admin review instead); keep your listings accurate — three strikes suspends selling on your account. Countering is always penalty-free.',
      'The offer sets the price. The Platform Fee follows the listing: on a Marketplace listing the buyer pays the category-based fee at checkout and you receive the agreed price; on an auction the flat 5% / 5% split applies.',
      'As with every sale, you are paid out once delivery is confirmed, or automatically 48 hours after delivery if no issue is raised.',
    ],
  },
];

export default function HowSellingWorksPage() {
  return (
    <main className="fg-help fg-selling-page max-w-[760px] mx-auto px-4 py-10">
      <h1
        className="fg-page-title"
        style={{
          color: 'var(--text-primary)',
          fontWeight: 500,
          letterSpacing: '-0.01em',
        }}
      >
        How selling works
      </h1>
      <p className="fg-help-intro text-sm mt-2" style={{ color: 'var(--text-tertiary)' }}>
        There are three ways to list an item on ALL Outdoor. Pick the one that
        fits what you&apos;re selling — you can always change it before it goes
        live.
      </p>

      <div className="fg-selling-list mt-8 flex flex-col gap-4">
        {MODES.map((m) => (
          <section
            key={m.name}
            className="fg-card fg-selling-card rounded-[10px] p-5"
            style={{
              background: 'var(--bg-card)',
              border: '0.5px solid var(--border)',
            }}
          >
            <h2
              className="text-lg"
              style={{ color: 'var(--text-primary)', fontWeight: 600 }}
            >
              {m.name}
            </h2>
            <p
              className="text-sm mt-1"
              style={{ color: 'var(--text-secondary)' }}
            >
              {m.tagline}
            </p>

            <p
              className="fg-kicker text-xs mt-4 mb-1"
              style={{ color: 'var(--text-tertiary)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em' }}
            >
              Best for
            </p>
            <ul className="flex flex-col gap-1">
              {m.bestFor.map((b) => (
                <li
                  key={b}
                  className="text-sm"
                  style={{ color: 'var(--text-secondary)', lineHeight: 1.6 }}
                >
                  • {b}
                </li>
              ))}
            </ul>

            <p
              className="fg-kicker text-xs mt-4 mb-1"
              style={{ color: 'var(--text-tertiary)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em' }}
            >
              How it works
            </p>
            <ul className="flex flex-col gap-1">
              {m.how.map((h) => (
                <li
                  key={h}
                  className="text-sm"
                  style={{ color: 'var(--text-secondary)', lineHeight: 1.6 }}
                >
                  • {h}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      {/* Regulated-category note — a hand-over method, not a fifth selling
          style. Members-only detail (which authority, which forms, what is
          captured) lives in the Regulated Items Annex.
          ⚠️ "some categories may not be listed at all" is a deliberately
          unnamed prohibition. A sentence naming the barred goods sat here
          until 2026-08-21; this page is public and crawlable, and a policy
          classifier scores the noun whether the sentence permits or forbids
          it. The ban is NOT relaxed — it is enforced in code at
          listing-create and spelled out to members in the Annex. Keep the
          notice here generic and let the link carry the specifics. */}
      <div
        className="fg-callout rounded-[10px] p-5 mt-4"
        style={{ background: 'var(--bg-inset)', border: '0.5px solid var(--border)' }}
      >
        <h2 className="text-base" style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
          Selling in a regulated category?
        </h2>
        <p className="text-sm mt-1" style={{ color: 'var(--text-secondary)', lineHeight: 1.6 }}>
          Some categories are open to registered members only, and an item
          that requires a licence or permit cannot be couriered. By law it is
          handed over through an authorised dealer and the buyer collects it
          there once the paperwork is done. You will be asked for the
          identifying and licence details the law requires when you list, and
          the listing is checked before it goes live. Additional terms apply
          to regulated categories, and some categories may not be listed at
          all. See the{' '}
          <Link href="/members/regulated-items" style={{ color: 'var(--red)', textDecoration: 'underline' }}>
            Regulated Items Annex
          </Link>
          , available to registered members.
        </p>
      </div>

      <p className="fg-body-copy text-sm mt-6" style={{ color: 'var(--text-secondary)' }}>
        Whichever you choose, the basics are the same: listing is free,
        listings are checked before they go live, you are{' '}
        <strong style={{ color: 'var(--text-primary)' }}>paid out once delivery is confirmed — or automatically 48 hours after delivery if no issue is raised</strong>,
        and you are shown{' '}
        <strong style={{ color: 'var(--text-primary)' }}>both numbers — what you receive and what buyers will see</strong>{' '}
        before you publish. Delivery is quoted at checkout and paid by the
        buyer. The bands and a worked example are on our{' '}
        <Link href="/fees" style={{ color: 'var(--red)', textDecoration: 'underline' }}>
          Fees
        </Link>{' '}
        page.
      </p>

      <div className="fg-cta-row mt-6 flex flex-wrap gap-3">
        <Link
          href="/listings/new"
          className="fg-button inline-block text-sm px-5 py-2.5 rounded-[6px]"
          style={{ background: 'var(--action-primary-bg)', color: '#fff', fontWeight: 500 }}
        >
          Start selling
        </Link>
        <Link
          href="/faq"
          className="fg-button fg-button--quiet inline-block text-sm px-5 py-2.5 rounded-[6px]"
          style={{ border: '0.5px solid var(--border)', color: 'var(--text-secondary)' }}
        >
          More FAQs
        </Link>
      </div>
    </main>
  );
}
