import type { MetadataRoute } from 'next';

// Generated /robots.txt — the 18+ entrance gate was removed on 2026-12-16.
// The storefront (home, listings, categories, brands, seller profiles and
// public help/legal pages) is now crawlable. Member-only account surfaces and
// single-use credential links stay out of the crawl.
//
// The canonical host comes from NEXT_PUBLIC_SITE_URL — fallback to production
// so local builds still emit usable robots.txt content.

const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, '') ?? 'https://alloutdoor.co.za';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: [
          '/admin',
          '/api/',
          // Member-only account surfaces (middleware redirects these to
          // /sign-in too; a Disallow keeps them out of the crawl budget).
          '/documents',
          '/account',
          '/settings',
          '/profile',
          '/my',
          '/messages',
          '/notifications',
          '/wishlist',
          '/saved-searches',
          '/orders',
          '/transactions',
          '/offers',
          '/cart',
          '/checkout',
          '/dashboard',
          '/shipping',
          '/value',
          '/kyc',
          '/scan',
          '/community/me',
          '/community/settings',
          '/licence-centre',
          '/listings/new',
          // Auth flows and machine-facing plumbing.
          '/sign-in',
          '/sign-up',
          '/forgot-password',
          '/reset-password',
          '/verify-email',
          '/verify-phone',
          '/coming-soon',
          '/preview',
          '/offline',
          // Single-use credential links. These are public by design but must
          // never be indexed: the token in the URL is the credential.
          '/a/',
          '/v/',
          '/witness/',
          '/consent/',
          '/dealer-portal/',
          '/licence-centre/print/book/',
          '/scan/handoff',
          '/scan/selftest',
          // Noindex legal annexes and the retired gate path.
          '/regulated-categories',
          '/members/',
          '/gate',
        ],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
