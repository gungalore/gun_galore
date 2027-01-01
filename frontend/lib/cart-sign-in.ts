import { localizePath, type Locale } from '@/i18n/config';

/** The cart route. The cart itself lives in the browser's localStorage. */
export const CART_PATH = '/cart';

/**
 * Sign-in link for the signed-out cart CTA and the checkout guard.
 *
 * The cart is public now: a visitor can review it without a session, and only
 * the checkout POST needs an account. This keeps the cart local while the
 * sign-in round trip returns the member to the cart in their current language.
 *
 * `redirect_url` is a root-relative path, so it passes the sign-in form's
 * same-origin-only allowlist (`safeRedirect` in sign-in-form.tsx): English
 * gets `/cart`, Afrikaans gets `/af/cart`.
 */
export function cartSignInHref(locale: Locale): string {
  const signInPath = localizePath('/sign-in', locale);
  const returnPath = localizePath(CART_PATH, locale);
  return `${signInPath}?redirect_url=${encodeURIComponent(returnPath)}`;
}

/**
 * Should a checkout click go to sign-in instead of the checkout POST?
 *
 * Only a resolved signed-out visitor redirects here. While AuthProvider is
 * still loading, checkout() tries getToken() first and redirects only if no
 * session turns out to exist — so a member is never bounced to sign-in by a
 * slow session read.
 */
export function checkoutNeedsSignIn(
  isLoaded: boolean,
  isSignedIn: boolean,
): boolean {
  return isLoaded && !isSignedIn;
}
