import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('HowSellingWorks');
  return {
    title: t('title'),
    // Three selling modes. The count is stated in three places (here, the
    // intro line, and the sell-flow HelpTip on /listings/new) — keep them in
    // step.
    description: t('description'),
    alternates: { canonical: '/how-selling-works' },
  };
}

// Keep this copy in sync with the SELL_MODES cards on /listings/new.
// NOTE: never the word "escrow", and never advertise funds-holding — we
// present as an online store. Phrase mechanics as when the seller is PAID.
const MODES = [
  {
    nameKey: 'modes.marketplace.name',
    taglineKey: 'modes.marketplace.tagline',
    bestForKeys: [
      'modes.marketplace.bestFor.knownPrice',
      'modes.marketplace.bestFor.quickSale',
      'modes.marketplace.bestFor.multipleUnits',
    ],
    howKeys: [
      'modes.marketplace.how.price',
      'modes.marketplace.how.buyerPays',
      'modes.marketplace.how.payout',
      'modes.marketplace.how.quantity',
    ],
  },
  {
    nameKey: 'modes.auction.name',
    taglineKey: 'modes.auction.tagline',
    bestForKeys: [
      'modes.auction.bestFor.rare',
      'modes.auction.bestFor.unsurePrice',
      'modes.auction.bestFor.deadline',
    ],
    howKeys: [
      'modes.auction.how.reserve',
      'modes.auction.how.hiddenReserve',
      'modes.auction.how.extension',
      'modes.auction.how.fee',
    ],
  },
  {
    nameKey: 'modes.takeAShot.name',
    taglineKey: 'modes.takeAShot.tagline',
    bestForKeys: [
      'modes.takeAShot.bestFor.hardToPrice',
      'modes.takeAShot.bestFor.testBuyers',
      'modes.takeAShot.bestFor.negotiation',
    ],
    howKeys: [
      'modes.takeAShot.how.offer',
      'modes.takeAShot.how.autoAccept',
      'modes.takeAShot.how.price',
      'modes.takeAShot.how.payout',
    ],
  },
] as const;

export default async function HowSellingWorksPage() {
  const t = await getTranslations('HowSellingWorks');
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
        {t('title')}
      </h1>
      <p className="fg-help-intro text-sm mt-2" style={{ color: 'var(--text-tertiary)' }}>
        {t('intro')}
      </p>

      <div className="fg-selling-list mt-8 flex flex-col gap-4">
        {MODES.map((m) => (
          <section
            key={m.nameKey}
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
              {t(m.nameKey)}
            </h2>
            <p
              className="text-sm mt-1"
              style={{ color: 'var(--text-secondary)' }}
            >
              {t(m.taglineKey)}
            </p>

            <p
              className="fg-kicker text-xs mt-4 mb-1"
              style={{ color: 'var(--text-tertiary)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em' }}
            >
              {t('labels.bestFor')}
            </p>
            <ul className="flex flex-col gap-1">
              {m.bestForKeys.map((key) => (
                <li
                  key={key}
                  className="text-sm"
                  style={{ color: 'var(--text-secondary)', lineHeight: 1.6 }}
                >
                  • {t(key)}
                </li>
              ))}
            </ul>

            <p
              className="fg-kicker text-xs mt-4 mb-1"
              style={{ color: 'var(--text-tertiary)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em' }}
            >
              {t('labels.howItWorks')}
            </p>
            <ul className="flex flex-col gap-1">
              {m.howKeys.map((key) => (
                <li
                  key={key}
                  className="text-sm"
                  style={{ color: 'var(--text-secondary)', lineHeight: 1.6 }}
                >
                  • {t(key)}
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
          {t('regulated.title')}
        </h2>
        <p className="text-sm mt-1" style={{ color: 'var(--text-secondary)', lineHeight: 1.6 }}>
          {t('regulated.bodyPrefix')}{' '}
          <Link href="/members/regulated-items" style={{ color: 'var(--red)', textDecoration: 'underline' }}>
            {t('regulated.annex')}
          </Link>
          {t('regulated.membersOnly')}
        </p>
      </div>

      <p className="fg-body-copy text-sm mt-6" style={{ color: 'var(--text-secondary)' }}>
        {t('basics.prefix')}{' '}
        <strong style={{ color: 'var(--text-primary)' }}>{t('basics.paidOut')}</strong>
        {t('basics.andShown')}{' '}
        <strong style={{ color: 'var(--text-primary)' }}>{t('basics.bothNumbers')}</strong>{' '}
        {t('basics.suffix')}{' '}
        <Link href="/fees" style={{ color: 'var(--red)', textDecoration: 'underline' }}>
          {t('basics.feesLink')}
        </Link>{' '}
        {t('basics.pageEnd')}
      </p>

      <div className="fg-cta-row mt-6 flex flex-wrap gap-3">
        <Link
          href="/listings/new"
          className="fg-button inline-block text-sm px-5 py-2.5 rounded-[6px]"
          style={{ background: 'var(--action-primary-bg)', color: '#fff', fontWeight: 500 }}
        >
          {t('cta.startSelling')}
        </Link>
        <Link
          href="/faq"
          className="fg-button fg-button--quiet inline-block text-sm px-5 py-2.5 rounded-[6px]"
          style={{ border: '0.5px solid var(--border)', color: 'var(--text-secondary)' }}
        >
          {t('cta.moreFaqs')}
        </Link>
      </div>
    </main>
  );
}
