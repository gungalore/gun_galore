import { Suspense } from 'react';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { Logo } from '@/components/brand/Logo';
import { BRAND_NAME } from '@/lib/brand';
import { SignInForm } from './sign-in-form';

export async function generateMetadata() {
  const t = await getTranslations('Auth');
  return { title: t('signIn') };
}

export default async function SignInPage() {
  const t = await getTranslations('Auth');
  return (
    <main className="fg-auth">
      <div className="fg-auth-shell">
        <Link href="/" aria-label={BRAND_NAME} className="fg-auth-brand">
          <Logo height={44} priority />
        </Link>
        <div className="fg-auth-card">
          <h1 className="fg-page-title fg-page-title--compact">
            {t('signIn')}
          </h1>
          {/* useSearchParams needs a Suspense boundary in the App Router. */}
          <Suspense
            fallback={<p className="fg-auth-loading">{t('loadingSignIn')}</p>}
          >
            <SignInForm />
          </Suspense>
        </div>
      </div>
    </main>
  );
}
