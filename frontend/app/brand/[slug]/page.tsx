import Link from 'next/link';
import { BrowseRailShell } from '@/components/browse-rail-shell';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { viewerFetch } from '@/lib/api-viewer';
import { BRAND_NAME } from '@/lib/brand';
import { localizePath, normalizeLocale } from '@/i18n/config';
import { BrowseResponse, BrandSummary } from '@/lib/types';
import { ListingCard } from '@/components/listing-card';
import { DistanceProvider } from '@/lib/distance-context';
import { Pagination } from '@/components/pagination';
import { BrowseUnavailable } from '@/components/browse-unavailable';
import { CatalogLiveRefresh } from '@/components/catalog-live-refresh';

const PAGE_SIZE = 24;

// P5.7 — brand landing page. Mirrors /category/[slug]: SEO-indexable, gated
// server-side (the /listings/brand/:slug endpoint 404s a brand too thin to
// warrant its own page), grid fed by ?brandSlug so every casing variant folds
// into one page.

async function getBrand(slug: string): Promise<BrandSummary | null> {
  return viewerFetch<BrandSummary>(
    `/listings/brand/${encodeURIComponent(slug)}`,
  ).catch(() => null);
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const t = await getTranslations('PublicPages');
  const locale = normalizeLocale(await getLocale());
  const { slug } = await params;
  const brand = await getBrand(slug);
  if (!brand) return { title: t('brandNotFound') };
  const title = t('brandMetaForSale', { brand: brand.label });
  const ogTitle = `${title} — ${BRAND_NAME}`;
  // Shared blurb (mirrors lib/seo.ts) through the catalogue — brand pages
  // cover camp fridges and rods as often as rifles, so the snippet leads
  // outdoor like every other surface.
  const description = t('brandMetaDescription', {
    what: t('brandMetaDescriptionWhat', { brand: brand.label }),
    brand: BRAND_NAME,
  });
  const path = localizePath(`/brand/${brand.slug}`, locale);
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { title: ogTitle, description, url: path },
  };
}

export default async function BrandPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ page?: string }>;
}) {
  const t = await getTranslations('PublicPages');
  const locale = normalizeLocale(await getLocale());
  const numberLocale = locale === 'af' ? 'af-ZA' : 'en-ZA';
  const { slug } = await params;
  const { page: pageParam } = await searchParams;
  const page = Math.max(1, parseInt(pageParam ?? '1', 10) || 1);

  const brand = await getBrand(slug);
  if (!brand) notFound();

  const qs = new URLSearchParams({
    brandSlug: brand.slug,
    page: String(page),
    limit: String(PAGE_SIZE),
  });
  const browse = await viewerFetch<BrowseResponse>(`/listings?${qs}`).catch(
    // ⚠️ null, NOT an empty page. Swallowing the failure into
    // `{ listings: [], total: 0 }` made a backend that did not answer render
    // "No listings ... yet" — a claim about our inventory made at the one
    // moment we did not know it. See <BrowseUnavailable/>.
    () => null,
  );

  const totalPages = Math.max(1, Math.ceil((browse?.total ?? 0) / PAGE_SIZE));
  const pageHref = (p: number) => `/brand/${brand.slug}?page=${p}`;

  return (
    <main className="max-w-[var(--page-max)] mx-auto px-4 py-8">
      <CatalogLiveRefresh />
      <BrowseRailShell>
      {/* Breadcrumb */}
      <nav aria-label={t('brandBreadcrumb')} className="fg-crumb">
        <Link href="/">
          {t('brandHome')}
        </Link>
        <span aria-hidden>/</span>
        <Link href="/brands">
          {t('brandCrumbBrands')}
        </Link>
        <span aria-hidden>/</span>
        <span className="fg-crumb-current">{brand.label}</span>
      </nav>

      <h1 className="fg-page-title">
        {brand.label}
      </h1>
      <p className="fg-result-meta">
        {/* No count when the browse failed — "0 listings" is the same false
            claim as the empty grid, just shorter. */}
        {browse
          ? t('brandCount', {
              count: browse.total,
              formatted: browse.total.toLocaleString(numberLocale),
            })
          : '\u00a0'}
      </p>

      {/* Listings */}
      {!browse ? (
        <BrowseUnavailable scopeName={brand.label} />
      ) : browse.listings.length === 0 ? (
        <div className="mt-8 fg-card fg-card--compact fg-empty">
          {t('brandEmpty', { brand: brand.label })}
        </div>
      ) : (
        <DistanceProvider ids={browse.listings.map((listing) => listing.id)}>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 mt-6">
            {browse.listings.map((l) => (
              <ListingCard key={l.id} listing={l} />
            ))}
          </div>
        </DistanceProvider>
      )}

      {/* Pagination */}
      <Pagination currentPage={page} totalPages={totalPages} hrefFor={pageHref} />
    </BrowseRailShell>
    </main>
  );
}
