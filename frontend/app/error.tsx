'use client';

import { useEffect } from 'react';
import Link from 'next/link';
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
  useEffect(() => {
    // eslint-disable-next-line no-console
    console.error('[error.tsx]', error);
  }, [error]);

  return (
    <main className="fg-auth">
      <div className="fg-auth-card fg-auth-card--center fg-state-card">
        <Logo height={40} priority className="fg-state-brand" />
        <p className="fg-eyebrow">
          Something broke
        </p>
        <h1 className="fg-page-title fg-page-title--compact">
          We hit an unexpected error
        </h1>
        <p className="fg-state-body">
          Something on our side went wrong. Try the action again — if
          it keeps failing, head back to the homepage and let us know
          via support.
        </p>
        {error.digest && (
          <p
            className="fg-state-small"
            style={{ fontFamily: 'monospace' }}
          >
            Error ID: {error.digest}
          </p>
        )}
        <div className="fg-state-actions">
          <button
            type="button"
            onClick={() => reset()}
            className="fg-button"
          >
            Try again
          </button>
          <Link
            href="/"
            className="fg-button fg-button--quiet"
          >
            Back home
          </Link>
        </div>
      </div>
    </main>
  );
}
