import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { BRAND_NAME } from '@/lib/brand';
import { Logo } from '@/components/brand/Logo';
import { ActionBox } from '@/components/action-box';
import { ActionBoxLink } from '@/components/action-box-link';

// ⚠️ PUBLIC, META-SAFE SURFACE. This is the only licence-application page a
// crawler or a WhatsApp link-preview should ever see. It deliberately avoids
// restricted product vocabulary and imagery; the detailed application lives
// behind auth at /licence-centre/applications. Do not add a crawler/user-agent
// branch here — the page is genuinely neutral for every visitor.
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('SmallSurfaces');
  return {
    title: t('motivationMetaTitle'),
    description: t('motivationMetaDescription'),
    alternates: { canonical: '/motivation' },
    openGraph: {
      title: t('motivationOgTitle', { brand: BRAND_NAME }),
      description: t('motivationOgDescription'),
      type: 'website',
      url: '/motivation',
    },
  };
}

const STEPS = [
  {
    titleKey: 'motivationStepSignInTitle',
    bodyKey: 'motivationStepSignInBody',
  },
  {
    titleKey: 'motivationStepApplicationTitle',
    bodyKey: 'motivationStepApplicationBody',
  },
  {
    titleKey: 'motivationStepReviewTitle',
    bodyKey: 'motivationStepReviewBody',
  },
] as const;

export default async function MotivationPage() {
  const t = await getTranslations('SmallSurfaces');

  return (
    <>
      <header
        className="mx-auto flex items-center px-4 py-4 sm:px-6"
        style={{ maxWidth: 'var(--content-max)' }}
      >
        <Link href="/" aria-label={BRAND_NAME} style={{ display: 'inline-flex' }}>
          <Logo height={34} priority />
        </Link>
      </header>
      <main
        className="mx-auto px-4 py-8 sm:px-6 sm:py-12"
        style={{ maxWidth: 'var(--content-max)' }}
      >
      <p
        className="text-[11px] font-semibold uppercase tracking-[0.18em]"
        style={{ color: 'var(--text-tertiary)' }}
      >
        {t('motivationEyebrow')}
      </p>
      <h1
        className="fg-page-title mt-2 max-w-[720px]"
        style={{ color: 'var(--text-primary)' }}
      >
        {t('motivationHeading')}
      </h1>
      <p
        className="mt-3 max-w-[680px] text-[15px] leading-relaxed"
        style={{ color: 'var(--text-secondary)' }}
      >
        {t('motivationIntro')}
      </p>

      <div className="mt-6 max-w-[560px]">
        <ActionBox
          title={t('motivationActionTitle')}
          description={t('motivationActionDescription')}
          action={
            <ActionBoxLink href="/licence-centre/applications">
              {t('motivationActionCta')}
            </ActionBoxLink>
          }
        />
      </div>

      <section className="mt-10" aria-labelledby="how-it-works">
        <h2
          id="how-it-works"
          className="text-[15px] font-semibold"
          style={{ color: 'var(--text-primary)' }}
        >
          {t('motivationHowItWorks')}
        </h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          {STEPS.map((step, index) => (
            <div
              key={step.titleKey}
              style={{
                background: 'var(--bg-card)',
                border: '0.5px solid var(--border)',
                borderRadius: 8,
                padding: '13px 14px',
              }}
            >
              <p
                className="text-[11px] font-semibold uppercase tracking-[0.12em]"
                style={{ color: 'var(--text-tertiary)' }}
              >
                {t('motivationStepLabel', { number: index + 1 })}
              </p>
              <h3
                className="mt-1 text-[14px] font-semibold"
                style={{ color: 'var(--text-primary)' }}
              >
                {t(step.titleKey)}
              </h3>
              <p
                className="mt-1 text-[13px] leading-relaxed"
                style={{ color: 'var(--text-secondary)' }}
              >
                {t(step.bodyKey)}
              </p>
            </div>
          ))}
        </div>
      </section>

      <p className="mt-8 text-[12px] leading-relaxed" style={{ color: 'var(--text-tertiary)' }}>
        {t('motivationDisclaimer')}
      </p>
      </main>
    </>
  );
}
