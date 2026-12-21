// Safe local continuity for the installed PWA.
//
// Only ordinary browsing destinations are remembered. Checkout, sell/edit
// wizards, auth, verification, token links and internal tools must never be
// restored on a cold launch: those are deliberate acts, not "where I was".

export const PWA_LAST_ROUTE_KEY = 'gg-pwa-last-route';

const DEAD_PREFIXES = [
  '/admin',
  '/sign-in',
  '/sign-up',
  '/forgot-password',
  '/reset-password',
  '/verify-email',
  '/verify-phone',
  '/kyc',
  '/checkout',
  '/listings/new',
  '/offline',
  '/preview',
  '/scan',
  '/report-a-bug',
  '/a/',
  '/v/',
  '/consent/',
  '/witness/',
  '/dealer-portal/',
];

/** True only for an in-app, ordinary browsing route safe to restore. */
export function isSafePwaLastRoute(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 512) {
    return false;
  }
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) {
    return false;
  }
  try {
    const url = new URL(value, 'https://alloutdoor.local');
    if (url.origin !== 'https://alloutdoor.local') return false;
    const path = url.pathname;
    if (
      DEAD_PREFIXES.some((prefix) =>
        prefix.endsWith('/')
          ? path.startsWith(prefix)
          : path === prefix || path.startsWith(`${prefix}/`),
      )
    ) {
      return false;
    }
    // A single listing is fine; its edit-result/feedback routes are not.
    if (/^\/listings\/[^/]+\/(?:edit|result)(?:\/|$)/.test(path)) return false;
    return true;
  } catch {
    return false;
  }
}

export function readPwaLastRoute(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const value = window.localStorage.getItem(PWA_LAST_ROUTE_KEY);
    return isSafePwaLastRoute(value) ? value : null;
  } catch {
    return null;
  }
}

export function rememberPwaRoute(pathname: string, search: string): void {
  if (typeof window === 'undefined' || pathname === '/') return;
  const route = `${pathname}${search}`;
  if (!isSafePwaLastRoute(route)) return;
  try {
    window.localStorage.setItem(PWA_LAST_ROUTE_KEY, route);
  } catch {
    /* storage unavailable or full — continuity is best effort */
  }
}
