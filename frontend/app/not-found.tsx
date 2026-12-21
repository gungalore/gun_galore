import Link from 'next/link';
import { Logo } from '@/components/brand/Logo';

// Catches every unmatched route. Brand-styled, dark theme, no Clerk
// calls (so it renders even for signed-out users hitting bad URLs).

export const metadata = {
  title: 'Page not found — ALL Outdoor',
};

export default function NotFound() {
  return (
    <main className="fg-auth">
      <div className="fg-auth-card fg-auth-card--center fg-state-card">
        <Logo height={40} priority className="fg-state-brand" />
        <p className="fg-eyebrow">
          404 — Page not found
        </p>
        <h1 className="fg-page-title fg-page-title--compact">
          That page doesn&apos;t exist
        </h1>
        <p className="fg-state-body">
          The URL might be mistyped, or the listing might have sold.
          Try one of these:
        </p>
        <div className="fg-state-actions">
          <Link href="/" className="fg-button">
            Browse the store
          </Link>
          <Link
            href="/?listingType=AUCTION"
            className="fg-button fg-button--quiet"
          >
            Auctions
          </Link>
        </div>
      </div>
    </main>
  );
}
