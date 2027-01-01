import { Suspense } from 'react';
import { getTranslations } from 'next-intl/server';
import { VerifyPhoneForm } from './verify-phone-form';

export async function generateMetadata() {
  const t = await getTranslations('Auth');
  return { title: t('verifyPhoneTitle') };
}

/**
 * Phone verification. Unlike /verify-email this is INSIDE the app shell — the
 * member is already signed in, and the page is reached from checkout, the sell
 * form or a "verify" prompt. `/verify-phone?next=/checkout/...` comes back to
 * where they were.
 */
export default async function VerifyPhonePage() {
  const t = await getTranslations('Auth');
  return (
    <main className="fg-auth fg-auth--app">
      <div className="fg-auth-shell">
        <div className="fg-auth-card">
          <Suspense
            fallback={
              <p className="fg-auth-loading">{t('loadingAccount')}</p>
            }
          >
            <VerifyPhoneForm />
          </Suspense>
        </div>
      </div>
    </main>
  );
}
