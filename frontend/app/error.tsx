'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Logo } from '@/components/brand/Logo';

// Root-level error boundary — catches anything an inner page or its
// data fetch throws that Next can't otherwise handle. Must be a
// client component because error boundaries are inherently runtime
// behaviour.
//
// Sentry would normally hook here in production; for now we just log
// to the console so a dev can see the stack. The `reset()` callback
// re-renders the failing tree — useful for transient network blips.

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations('ErrorPage');

  useEffect(() => {
    // eslint-disable-next-line no-console
    console.error('[error.tsx]', error);
  }, [error]);

  return (
    <main className="fg-auth">
      <div className="fg-auth-card fg-auth-card--center fg-state-card">
        <Logo height={40} priority className="fg-state-brand" />
        <p className="fg-eyebrow">{t('eyebrow')}</p>
        <h1 className="fg-page-title fg-page-title--compact">
          {t('heading')}
        </h1>
        <p className="fg-state-body">{t('body')}</p>
        {error.digest && (
          <p
            className="fg-state-small"
            style={{ fontFamily: 'monospace' }}
          >
            {t('errorId')} {error.digest}
          </p>
        )}
        <div className="fg-state-actions">
          <button
            type="button"
            onClick={() => reset()}
            className="fg-button"
          >
            {t('tryAgain')}
          </button>
          <Link
            href="/"
            className="fg-button fg-button--quiet"
          >
            {t('backHome')}
          </Link>
        </div>
      </div>
    </main>
  );
}
