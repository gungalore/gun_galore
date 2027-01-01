import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { Logo } from '@/components/brand/Logo';

// Catches every unmatched route. Brand-styled, dark theme, no Clerk
// calls (so it renders even for signed-out users hitting bad URLs).

export async function generateMetadata() {
  const t = await getTranslations('NotFoundPage');
  return { title: t('metadataTitle') };
}

export default async function NotFound() {
  const t = await getTranslations('NotFoundPage');
  return (
    <main className="fg-auth">
      <div className="fg-auth-card fg-auth-card--center fg-state-card">
        <Logo height={40} priority className="fg-state-brand" />
        <p className="fg-eyebrow">{t('eyebrow')}</p>
        <h1 className="fg-page-title fg-page-title--compact">
          {t('heading')}
        </h1>
        <p className="fg-state-body">
          {t('body')}
        </p>
        <div className="fg-state-actions">
          <Link href="/" className="fg-button">
            {t('browseStore')}
          </Link>
          <Link
            href="/?listingType=AUCTION"
            className="fg-button fg-button--quiet"
          >
            {t('auctions')}
          </Link>
        </div>
      </div>
    </main>
  );
}
