export const LOCALES = ['en', 'af'] as const;

export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = 'en';
export const LOCALE_COOKIE = 'NEXT_LOCALE';
export const LOCALE_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

export function isLocale(value: string | null | undefined): value is Locale {
  return value === 'en' || value === 'af';
}

export function normalizeLocale(value: string | null | undefined): Locale {
  return isLocale(value) ? value : DEFAULT_LOCALE;
}

/**
 * Prefix a root-relative website path for a locale.
 * English stays unprefixed; Afrikaans lives under /af.
 */
export function localizePath(pathname: string, locale: Locale): string {
  if (locale === DEFAULT_LOCALE) return pathname;
  if (!pathname.startsWith('/')) return pathname;
  return pathname === '/' ? '/af' : `/af${pathname}`;
}

export function stripLocalePrefix(pathname: string): string {
  if (pathname === '/af') return '/';
  if (pathname.startsWith('/af/')) return pathname.slice(3) || '/';
  return pathname;
}

export function hasAfrikaansPrefix(pathname: string): boolean {
  return pathname === '/af' || pathname.startsWith('/af/');
}

// Pages/documents that deliberately remain English-only. The unlocalised
// legal policies and admin routes must never be reached under /af (otherwise
// an English document would be served with lang="af").
const NON_LOCALIZED_PREFIXES = [
  '/api',
  '/admin',
  '/terms',
  '/privacy',
  '/acceptable-use',
  '/refund-policy',
  '/aml-policy',
  '/cookies',
  '/paia',
  '/fees',
  '/complaints',
  '/contact',
  '/legal',
  '/about',
  '/community-guidelines',
  '/data-deletion',
  '/regulated-categories',
  '/firearms-compliance',
  '/members/regulated-items',
  '/coming-soon',
  '/preview',
  '/gate',
];

export function isLocaleLocalizablePath(pathname: string): boolean {
  const path = stripLocalePrefix(pathname);
  if (path === '/manifest.webmanifest' || path === '/sitemap.xml' || path === '/robots.txt') {
    return false;
  }
  if (/\.[a-z0-9]{2,8}$/i.test(path)) return false;
  return !NON_LOCALIZED_PREFIXES.some(
    (prefix) => path === prefix || path.startsWith(`${prefix}/`),
  );
}
