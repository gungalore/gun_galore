import {
  LOCALE_COOKIE,
  LOCALE_COOKIE_MAX_AGE_SECONDS,
  isLocaleLocalizablePath,
  stripLocalePrefix,
  type Locale,
} from '@/i18n/config';

// The first-visit preferences modal and its browser-local onboarding marker
// were retired: a first visit opens straight onto the storefront with smart
// defaults, and Language / Theme / Default landing page stay on /account.
// This module now only owns the locale cookie and the account-locale guard.

export function writeLocaleCookie(locale: Locale): void {
  if (typeof document === 'undefined') return;
  document.cookie =
    `${LOCALE_COOKIE}=${locale}; path=/; max-age=${LOCALE_COOKIE_MAX_AGE_SECONDS}; SameSite=Lax`;
}

// Credential and handoff flows where a full navigation to the account's saved
// locale would interrupt an in-flight login, checkout or token handoff. After
// sign-in the cookie is already set, so the post-login redirect lands on the
// localized URL without a second navigation from here.
const NO_AUTO_LOCALE_PREFIXES = [
  '/sign-in',
  '/sign-up',
  '/forgot-password',
  '/reset-password',
  '/verify-email',
  '/verify-phone',
  '/a/',
  '/checkout',
  '/kyc/verify',
  '/scan/handoff',
  '/offline',
];

export function shouldApplyAccountLocale(pathname: string): boolean {
  if (!isLocaleLocalizablePath(pathname)) return false;
  const path = stripLocalePrefix(pathname);
  return !NO_AUTO_LOCALE_PREFIXES.some((prefix) =>
    prefix.endsWith('/')
      ? path.startsWith(prefix)
      : path === prefix || path.startsWith(`${prefix}/`),
  );
}
