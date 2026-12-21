import type { Metadata } from 'next';
import Link from 'next/link';
import { serverAuth } from '../../lib/auth-server';
import { BRAND_NAME } from '../../lib/brand';
import { ValuationFlow } from '../../components/valuation/valuation-flow';

// Viewer-varying (signed-in vs gate) and never shared-cached.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Value My Item',
  description: `Get an estimate of what your item is worth from live South African listings on ${BRAND_NAME}.`,
  robots: { index: false, follow: false },
};

export default async function ValuePage() {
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
            Members only
          </p>
          <h1 className="fg-page-title fg-page-title--compact">
            Value My Item
          </h1>
          <p className="fg-state-body">
            Sign in to add photos and get an estimate of what your item is worth.
          </p>
          <Link
            href="/sign-in?redirect_url=/value"
            className="fg-button"
            style={{ marginTop: 22 }}
          >
            Sign in
          </Link>
        </div>
      )}
    </main>
  );
}
