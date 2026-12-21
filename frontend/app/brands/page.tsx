import Link from 'next/link';
import { BrowseRailShell } from '@/components/browse-rail-shell';
import type { Metadata } from 'next';
import { viewerFetch } from '@/lib/api-viewer';
import { browseMetaDescription } from '@/lib/seo';
import type { BrandSummary } from '@/lib/types';

// P5.7 — brand index. Lists every brand that clears the min-listings gate so
// both shoppers and crawlers can reach the per-brand landing pages.

export const metadata: Metadata = {
  title: 'Shop by brand',
  // Shared blurb (lib/seo.ts) so the brand index, brand pages and category
  // pages all describe the marketplace the same outdoor-first way.
  description: browseMetaDescription('gear by brand'),
  alternates: { canonical: '/brands' },
};

export default async function BrandsPage() {
  const brands = await // Brand folding now varies by viewer (firearm makes are members-only), so
  // this can no longer sit in Next's SHARED data cache.
  viewerFetch<BrandSummary[]>('/listings/brand-index').catch(
    () => [] as BrandSummary[],
  );

  return (
    <main className="max-w-[var(--page-max)] mx-auto px-4 py-8">
      <BrowseRailShell>
      <nav aria-label="Breadcrumb" className="fg-crumb">
        <Link href="/">
          Home
        </Link>
        <span aria-hidden>/</span>
        <span className="fg-crumb-current">Brands</span>
      </nav>

      <h1 className="fg-page-title">Shop by brand</h1>
      <p className="fg-result-meta">
        {brands.length.toLocaleString('en-ZA')} brand
        {brands.length !== 1 ? 's' : ''} with listings right now
      </p>

      {brands.length === 0 ? (
        <div className="mt-8 fg-card fg-card--compact fg-empty">
          No brands to show yet. Check back soon.
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 mt-6">
          {brands.map((b) => (
            <Link
              key={b.slug}
              href={`/brand/${b.slug}`}
              className="fg-card fg-card--compact fg-brand-tile"
            >
              <span className="fg-brand-tile-name">{b.label}</span>
              <span className="fg-brand-tile-count">
                {b.count.toLocaleString('en-ZA')}
              </span>
            </Link>
          ))}
        </div>
      )}
    </BrowseRailShell>
    </main>
  );
}
