import { Suspense } from 'react';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { Logo } from '@/components/brand/Logo';
import { BRAND_NAME } from '@/lib/brand';
import { VerifyEmailForm } from './verify-email-form';

export async function generateMetadata() {
  const t = await getTranslations('Auth');
  return { title: t('verifyEmailTitle') };
}

export default async function VerifyEmailPage() {
  const t = await getTranslations('Auth');
  return (
    <main className="fg-auth">
      <div className="fg-auth-shell">
        <Link href="/" aria-label={BRAND_NAME} className="fg-auth-brand">
          <Logo height={44} priority />
        </Link>
        <div className="fg-auth-card">
          <Suspense
            fallback={<p className="fg-auth-loading">{t('loading')}</p>}
          >
            <VerifyEmailForm />
          </Suspense>
        </div>
      </div>
    </main>
  );
}
