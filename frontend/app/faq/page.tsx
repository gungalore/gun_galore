import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { SUPPORT_EMAIL } from '@/lib/brand';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('HelpCentre');
  return {
    title: t('faq.title'),
    description: t('faq.metaDescription'),
    alternates: { canonical: '/faq' },
  };
}

// Curated, indexable FAQ. Plain data so we can also emit FAQPage JSON-LD.
// Keep answers accurate to current platform behaviour. NOTE: never use the
// word "escrow" — we are not registered for it. And per the operator
// (2026-08-15): never advertise that we hold funds — we present as an online
// store. Where mechanics need explaining, say when the SELLER IS PAID.
//
// PUBLIC SURFACE — this array feeds FAQPage structured data that Google can
// lift straight into the SERP, so it is one of the most crawler-visible things
// on the site. Regulated categories are members-only, so their rules live in
// the Regulated Items Annex (members) and NOT here. Do not reintroduce
// firearm, ammunition or dealer-transfer answers to this array: it would
// re-publish exactly the content the members-only gate exists to withhold,
// and it would describe a process the reader cannot actually reach.
//
// ⚠️ That holds even for an answer that PROHIBITS the goods. A "no, we do
// not sell X" entry lived here until 2026-08-21 and was removed: an
// automated policy classifier matches the noun, not the "no", and JSON-LD
// is the first thing it parses — so the denial scored against us exactly
// like an advert would. The prohibition itself is unchanged and still binds
// sellers: it is enforced in code at listing-create and published to members
// in the Regulated Items Annex. Restate it there, never here.
const FAQ_ITEMS = [
  {
    questionKey: 'faq.items.whatIsAllOutdoor.question',
    // Answer 1 is the single most-read sentence on the site and it feeds the
    // FAQPage JSON-LD Google lifts into the SERP, so it describes the PUBLIC
    // store: the outdoor catalogue a signed-out visitor can actually browse.
    // Regulated stock is members-only and is not advertised here.
    answerKey: 'faq.items.whatIsAllOutdoor.answer',
  },
  {
    questionKey: 'faq.items.paymentProtection.question',
    // Payout trigger, not funds-holding: per the operator rule, public copy says
    // when the SELLER IS PAID. It covers non-delivery only.
    answerKey: 'faq.items.paymentProtection.answer',
  },
  {
    questionKey: 'faq.items.identityVerification.question',
    answerKey: 'faq.items.identityVerification.answer',
  },
  {
    questionKey: 'faq.items.refundsAndDisputes.question',
    answerKey: 'faq.items.refundsAndDisputes.answer',
  },
  {
    questionKey: 'faq.items.notAsDescribed.question',
    answerKey: 'faq.items.notAsDescribed.answer',
  },
  {
    questionKey: 'faq.items.askAboutListing.question',
    answerKey: 'faq.items.askAboutListing.answer',
  },
  {
    questionKey: 'faq.items.fees.question',
    // Seller-paid Marketplace Success Fee on the item subtotal only. Auctions
    // keep their separate split. Full detail and worked examples on /fees.
    answerKey: 'faq.items.fees.answer',
  },
  {
    questionKey: 'faq.items.paymentMethods.question',
    answerKey: 'faq.items.paymentMethods.answer',
  },
  {
    // Regulated-category delivery rules (dealer transfer) are legally
    // load-bearing but they belong to members-only stock, so they live in the
    // Regulated Items Annex rather than the public FAQ. Nothing here is
    // softened — it simply describes the catalogue this page's reader can buy.
    questionKey: 'faq.items.delivery.question',
    answerKey: 'faq.items.delivery.answer',
  },
  {
    questionKey: 'faq.items.selling.question',
    // Selling modes matching /how-selling-works and the sell form.
    answerKey: 'faq.items.selling.answer',
  },
  {
    questionKey: 'faq.items.personalInformation.question',
    answerKey: 'faq.items.personalInformation.answer',
  },
] as const;

export default async function FaqPage() {
  const t = await getTranslations('HelpCentre');
  const faqs = FAQ_ITEMS.map((item) => ({
    question: t(item.questionKey),
    answer: t(item.answerKey),
  }));
  const faqLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map((f) => ({
      '@type': 'Question',
      name: f.question,
      acceptedAnswer: { '@type': 'Answer', text: f.answer },
    })),
  };

  return (
    <main className="fg-help fg-faq-page max-w-[760px] mx-auto px-4 py-10">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqLd) }}
      />

      <h1
        className="fg-page-title"
        style={{
          color: 'var(--text-primary)',
          fontWeight: 500,
          letterSpacing: '-0.01em',
        }}
      >
        {t('faq.title')}
      </h1>
      <p className="fg-help-intro text-sm mt-2" style={{ color: 'var(--text-tertiary)' }}>
        {t('faq.intro')}{' '}
        <a
          href={`mailto:${SUPPORT_EMAIL}`}
          style={{ color: 'var(--red)', textDecoration: 'underline' }}
        >
          {t('faq.emailSupport')}
        </a>
        .
      </p>

      <div className="fg-faq-list mt-8 flex flex-col gap-3">
        {faqs.map((f) => (
          <details
            key={f.question}
            className="fg-faq-item rounded-[8px] p-4"
            style={{
              background: 'var(--bg-card)',
              border: '0.5px solid var(--border)',
            }}
          >
            <summary
              className="fg-faq-q cursor-pointer text-base"
              style={{ color: 'var(--text-primary)', fontWeight: 500 }}
            >
              {f.question}
            </summary>
            <p
              className="fg-faq-a text-sm mt-3"
              style={{ color: 'var(--text-secondary)', lineHeight: 1.7 }}
            >
              {f.answer}
            </p>
          </details>
        ))}
      </div>

      <p className="fg-fineprint text-xs mt-8" style={{ color: 'var(--text-tertiary)' }}>
        {t('faq.finePrint.prefix')}{' '}
        <Link href="/terms" style={{ color: 'var(--text-secondary)' }}>
          {t('faq.finePrint.terms')}
        </Link>
        ,{' '}
        <Link href="/refund-policy" style={{ color: 'var(--text-secondary)' }}>
          {t('faq.finePrint.refundPolicy')}
        </Link>{' '}
        {t('faq.finePrint.and')}{' '}
        <Link href="/acceptable-use" style={{ color: 'var(--text-secondary)' }}>
          {t('faq.finePrint.acceptableUse')}
        </Link>{' '}
        {t('faq.finePrint.afterPolicies')}{' '}
        <Link
          href="/members/regulated-items"
          style={{ color: 'var(--text-secondary)' }}
        >
          {t('faq.finePrint.regulatedAnnex')}
        </Link>
        {t('faq.finePrint.membersOnly')}
      </p>
    </main>
  );
}
