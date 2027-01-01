import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { serverAuth } from '../../lib/auth-server';
import { BRAND_NAME } from '../../lib/brand';
import { ValuationFlow } from '../../components/valuation/valuation-flow';

// Viewer-varying (signed-in vs gate) and never shared-cached.
export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('SmallSurfaces');
  return {
    title: t('valueTitle'),
    description: t('valueMetaDescription', { brand: BRAND_NAME }),
    robots: { index: false, follow: false },
  };
}

export default async function ValuePage() {
  const t = await getTranslations('SmallSurfaces');
  const { userId } = await serverAuth();

  return (
    <main
      className={userId ? 'fg-task mx-auto px-4 py-8' : 'fg-auth fg-task'}
      style={userId ? { maxWidth: 'var(--content-max)' } : undefined}
    >
      {userId ? (
        <ValuationFlow />
      ) : (
        <div className="fg-auth-card fg-auth-card--center fg-state-card">
          <p className="fg-eyebrow">
            {t('valueMembersOnly')}
          </p>
          <h1 className="fg-page-title fg-page-title--compact">
            {t('valueTitle')}
          </h1>
          <p className="fg-state-body">
            {t('valueSignInBody')}
          </p>
          <Link
            href="/sign-in?redirect_url=/value"
            className="fg-button"
            style={{ marginTop: 22 }}
          >
            {t('valueSignInCta')}
          </Link>
        </div>
      )}
    </main>
  );
}
