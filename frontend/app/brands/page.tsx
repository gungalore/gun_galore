import Link from 'next/link';
import { BrowseRailShell } from '@/components/browse-rail-shell';
import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { viewerFetch } from '@/lib/api-viewer';
import { BRAND_NAME } from '@/lib/brand';
import { localizePath, normalizeLocale } from '@/i18n/config';
import type { BrandSummary } from '@/lib/types';

// P5.7 — brand index. Lists every brand that clears the min-listings gate so
// both shoppers and crawlers can reach the per-brand landing pages.

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('PublicPages');
  const locale = normalizeLocale(await getLocale());
  return {
    title: t('brandsTitle'),
    // Mirrors the shared browse blurb in lib/seo.ts, through the catalogue so
    // the brand index, brand pages and category pages all describe the
    // marketplace the same outdoor-first way in every language.
    description: t('brandsMetaDescription', {
      what: t('brandsMetaDescriptionWhat'),
      brand: BRAND_NAME,
    }),
    alternates: { canonical: localizePath('/brands', locale) },
  };
}

export default async function BrandsPage() {
  const t = await getTranslations('PublicPages');
  const locale = normalizeLocale(await getLocale());
  const numberLocale = locale === 'af' ? 'af-ZA' : 'en-ZA';
  const brands = await // Brand folding now varies by viewer (firearm makes are members-only), so
  // this can no longer sit in Next's SHARED data cache.
  viewerFetch<BrandSummary[]>('/listings/brand-index').catch(
    () => [] as BrandSummary[],
  );

  return (
    <main className="max-w-[var(--page-max)] mx-auto px-4 py-8">
      <BrowseRailShell>
      <nav aria-label={t('brandsBreadcrumb')} className="fg-crumb">
        <Link href="/">
          {t('brandsHome')}
        </Link>
        <span aria-hidden>/</span>
        <span className="fg-crumb-current">{t('brandsCrumbCurrent')}</span>
      </nav>

      <h1 className="fg-page-title">{t('brandsTitle')}</h1>
      <p className="fg-result-meta">
        {t('brandsCount', {
          count: brands.length,
          formatted: brands.length.toLocaleString(numberLocale),
        })}
      </p>

      {brands.length === 0 ? (
        <div className="mt-8 fg-card fg-card--compact fg-empty">
          {t('brandsEmpty')}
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
                {b.count.toLocaleString(numberLocale)}
              </span>
            </Link>
          ))}
        </div>
      )}
    </BrowseRailShell>
    </main>
  );
}
