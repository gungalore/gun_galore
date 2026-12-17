import type { MetadataRoute } from 'next';
import { apiFetch } from '@/lib/api';
import type { CategoryWithCount, BrandSummary } from '@/lib/types';

// Real XML sitemap: the static top-of-funnel + legal routes PLUS every ACTIVE
// listing, populated category and sufficiently-stocked brand landing page. The
// 18+ entrance gate was removed on 2026-12-16 so this is now the public
// catalogue. Empty category pages are intentionally excluded: listing 300+
// "no listings yet" pages trains Google to treat the sitemap as low quality.
//
// LOAD-BEARING: every fetch below uses apiFetch (anonymous), NEVER viewerFetch.
// The content is intentionally viewer-independent; there is no crawler branch.
//
// ALSO LOAD-BEARING: no-store, and the route is force-dynamic. Next's fetch
// cache survives a rebuild, and a stale sitemap can advertise sold/removed
// listings. Three cheap API calls on a file crawlers fetch rarely beats that.
export const dynamic = 'force-dynamic';

const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, '') ?? 'https://alloutdoor.co.za';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const top: Array<{
    url: string;
    priority: number;
    changeFrequency: 'daily' | 'weekly' | 'monthly' | 'yearly';
  }> = [
    { url: '/', priority: 1.0, changeFrequency: 'daily' },
    { url: '/motivation', priority: 0.9, changeFrequency: 'weekly' },
    { url: '/about', priority: 0.5, changeFrequency: 'monthly' },
    { url: '/faq', priority: 0.5, changeFrequency: 'monthly' },
    { url: '/how-selling-works', priority: 0.5, changeFrequency: 'monthly' },
    { url: '/fees', priority: 0.5, changeFrequency: 'monthly' },
    { url: '/condition-guide', priority: 0.5, changeFrequency: 'monthly' },
    { url: '/brands', priority: 0.5, changeFrequency: 'weekly' },
    { url: '/contact', priority: 0.4, changeFrequency: 'monthly' },
    { url: '/support', priority: 0.4, changeFrequency: 'monthly' },
    { url: '/complaints', priority: 0.4, changeFrequency: 'monthly' },
  ];

  const legal = [
    '/terms',
    '/privacy',
    '/aml-policy',
    '/refund-policy',
    '/data-deletion',
    '/acceptable-use',
    '/cookies',
    '/paia',
    '/legal',
  ].map((u) => ({ url: u, priority: 0.3, changeFrequency: 'yearly' as const }));

  // Dynamic entries — fetched from the API; fall back to the static set if
  // the backend is unreachable at request time.
  const [listings, categories, brands] = await Promise.all([
    apiFetch<{ id: string; updatedAt: string }[]>('/listings/sitemap', {
      cache: 'no-store',
    }).catch(() => [] as { id: string; updatedAt: string }[]),
    // Rolled-up count: a parent is populated when any of its children has an
    // active listing, so the top-level hubs remain discoverable.
    apiFetch<CategoryWithCount[]>('/categories/with-counts', {
      cache: 'no-store',
    }).catch(() => [] as CategoryWithCount[]),
    // P5.7 — only brands that clear the min-listings gate get a page + entry.
    apiFetch<BrandSummary[]>('/listings/brand-index', {
      cache: 'no-store',
    }).catch(() => [] as BrandSummary[]),
  ]);

  const staticEntries: MetadataRoute.Sitemap = [...top, ...legal].map(
    ({ url, priority, changeFrequency }) => ({
      url: `${SITE_URL}${url}`,
      changeFrequency,
      priority,
    }),
  );

  const categoryEntries: MetadataRoute.Sitemap = categories
    .filter((c) => c.count > 0)
    .map((c) => ({
      url: `${SITE_URL}/category/${c.slug}`,
      changeFrequency: 'daily' as const,
      priority: 0.7,
    }));

  const listingEntries: MetadataRoute.Sitemap = listings.map((l) => ({
    url: `${SITE_URL}/listings/${l.id}`,
    lastModified: l.updatedAt,
    changeFrequency: 'weekly' as const,
    priority: 0.6,
  }));

  const brandEntries: MetadataRoute.Sitemap = brands.map((b) => ({
    url: `${SITE_URL}/brand/${b.slug}`,
    changeFrequency: 'daily' as const,
    priority: 0.6,
  }));

  return [
    ...staticEntries,
    ...categoryEntries,
    ...listingEntries,
    ...brandEntries,
  ];
}
