import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';
import { getTranslations } from 'next-intl/server';
import { serverAuth as auth } from '../../lib/auth-server';
import { ListingCard } from '@/components/listing-card';
import { DistanceProvider } from '@/lib/distance-context';
import { PageReveal } from '@/components/page-reveal';
import { Listing } from '@/lib/types';
import { WishlistRemoveButton } from './wishlist-remove-button';

// /wishlist — the saved-for-later index page.
//
// Server-fetches the user's saved listings via /wishlist (full Listing
// payload) and renders a grid. Live listings reuse the existing
// ListingCard component (so hearts hydrate from the WishlistProvider
// and toggling here removes the row on the next navigation back).
//
// Terminal-state listings (SOLD / CANCELLED / EXPIRED / REMOVED /
// AUCTION_ENDED_*) render greyed-out tombstones with an explicit
// "Remove" link — we don't silently drop them because the user
// otherwise wonders "where did my saved item go".

const API_URL = process.env.INTERNAL_API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

const TERMINAL_STATUSES = new Set<string>([
  'SOLD',
  'CANCELLED',
  'EXPIRED',
  'REMOVED',
  'AUCTION_ENDED_NO_RESERVE',
  'AUCTION_ENDED_NO_BIDS',
]);

const TERMINAL_LABEL_KEY: Record<string, string> = {
  SOLD: 'terminal.sold',
  CANCELLED: 'terminal.cancelled',
  EXPIRED: 'terminal.expired',
  REMOVED: 'terminal.removed',
  AUCTION_ENDED_NO_RESERVE: 'terminal.reserveNotMet',
  AUCTION_ENDED_NO_BIDS: 'terminal.noBids',
};

interface WishlistRow {
  savedAt: string;
  listing: Listing;
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('WishlistPage');
  return { title: t('metaTitle') };
}

export default async function WishlistPage() {
  const { userId, getToken } = await auth();
  if (!userId) redirect('/sign-in?redirect_url=/wishlist');

  const t = await getTranslations('WishlistPage');
  const token = await getToken();
  const res = await fetch(`${API_URL}/wishlist`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  const rows: WishlistRow[] = res.ok ? await res.json() : [];

  // Partition for display order: live first, then tombstones at the bottom.
  const live = rows.filter((r) => !TERMINAL_STATUSES.has(r.listing.status));
  const tombstones = rows.filter((r) => TERMINAL_STATUSES.has(r.listing.status));

  return (
    <main className="fg-member max-w-[var(--page-max)] mx-auto px-4 py-6">
      <PageReveal variant="slide-up">
      <header data-reveal className="mb-6">
        <h1
          className="fg-page-title fg-page-title--compact text-xl font-medium mb-1"
          style={{ color: 'var(--text-primary)' }}
        >
          {t('title')}
        </h1>
        <p className="fg-m-sub text-sm" style={{ color: 'var(--text-tertiary)' }}>
          {rows.length === 0
            ? t('emptySummary')
            : t('count', { count: rows.length })}
        </p>
      </header>

      {rows.length === 0 ? (
        /* Empty state — actionable CTAs into the two highest-volume
           shopping surfaces. Avoids the dead-end "nothing here" UX. */
        <div
          data-reveal
          className="fg-m-state rounded-[8px] py-12 px-6 text-center"
          style={{
            background: 'var(--bg-card)',
            border: '0.5px dashed var(--border)',
          }}
        >
          <p
            className="fg-m-state-title text-base mb-2"
            style={{ color: 'var(--text-primary)', fontWeight: 500 }}
          >
            {t('emptyTitle')}
          </p>
          <p
            className="fg-m-state-body text-sm mb-5 max-w-md mx-auto"
            style={{ color: 'var(--text-tertiary)' }}
          >
            {t('emptyBody')}
          </p>
          <div className="flex gap-2 justify-center flex-wrap">
            <Link
              href="/?listingType=BUY_NOW"
              className="fg-button"
              style={{
                background: 'var(--action-primary-bg)',
                color: '#fff',
                fontWeight: 500,
                textDecoration: 'none',
              }}
            >
              {t('browseMarketplace')}
            </Link>
            <Link
              href="/?listingType=AUCTION"
              className="fg-button fg-button--secondary"
              style={{
                background: 'var(--bg-inset)',
                color: 'var(--text-secondary)',
                border: '0.5px solid var(--border)',
                textDecoration: 'none',
              }}
            >
              {t('viewAuctions')}
            </Link>
          </div>
        </div>
      ) : (
        <>
          {live.length > 0 && (
            <DistanceProvider
              ids={live.map((row) => row.listing.id)}
            >
              <div
                data-reveal
                className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 mb-8"
              >
                {live.map((r) => (
                  <ListingCard key={r.listing.id} listing={r.listing} />
                ))}
              </div>
            </DistanceProvider>
          )}

          {tombstones.length > 0 && (
            <div data-reveal>
              <p
                className="fg-m-card-title text-xs uppercase tracking-wider mb-3"
                style={{ color: 'var(--text-tertiary)' }}
              >
                {t('noLongerAvailableCount', { count: tombstones.length })}
              </p>
              <div className="space-y-2">
                {tombstones.map((r) => {
                  const img =
                    r.listing.images.find((i) => i.isPrimary) ??
                    r.listing.images[0];
                  const label = t(
                    TERMINAL_LABEL_KEY[r.listing.status] ??
                      'terminal.unavailable',
                  );
                  return (
                    <div
                      key={r.listing.id}
                      className="fg-m-card flex items-center gap-3 p-3 rounded-[8px]"
                      style={{
                        background: 'var(--bg-card)',
                        border: '0.5px solid var(--border)',
                        opacity: 0.7,
                      }}
                    >
                      {img && (
                        <Image
                          src={img.url}
                          alt={r.listing.title}
                          width={56}
                          height={56}
                          sizes="56px"
                          className="w-14 h-14 rounded-[6px] object-cover shrink-0"
                          style={{ filter: 'grayscale(1)' }}
                        />
                      )}
                      <div className="flex-1 min-w-0">
                        <p
                          className="text-sm font-medium truncate"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {r.listing.title}
                        </p>
                        <p
                          className="text-xs mt-0.5"
                          style={{ color: 'var(--text-tertiary)' }}
                        >
                          {label}
                        </p>
                      </div>
                      <WishlistRemoveButton listingId={r.listing.id} />
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Browse-more CTA at the bottom of the wishlist — makes the
              page feel less like a dead-end. */}
          <div data-reveal className="mt-8 text-center">
            <Link
              href="/?listingType=BUY_NOW"
              prefetch
              className="fg-button fg-button--quiet fg-button--sm"
              style={{
                background: 'var(--bg-inset)',
                color: 'var(--text-secondary)',
                border: '0.5px solid var(--border)',
                textDecoration: 'none',
              }}
            >
              {t('browseMore')}
            </Link>
          </div>
        </>
      )}
      </PageReveal>
    </main>
  );
}
