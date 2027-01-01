import { describe, expect, it } from 'vitest';
import { CART_PATH, cartSignInHref, checkoutNeedsSignIn } from './cart-sign-in';

describe('signed-out cart sign-in link', () => {
  it('returns an English visitor to /cart', () => {
    expect(cartSignInHref('en')).toBe('/sign-in?redirect_url=%2Fcart');
    expect(
      decodeURIComponent(cartSignInHref('en').split('redirect_url=')[1]),
    ).toBe('/cart');
  });

  it('returns an Afrikaans visitor to the Afrikaans cart', () => {
    expect(cartSignInHref('af')).toBe(
      '/af/sign-in?redirect_url=%2Faf%2Fcart',
    );
    expect(
      decodeURIComponent(cartSignInHref('af').split('redirect_url=')[1]),
    ).toBe('/af/cart');
  });

  it('only ever hands the sign-in form a root-relative return path', () => {
    for (const locale of ['en', 'af'] as const) {
      const href = cartSignInHref(locale);
      expect(href.startsWith('/')).toBe(true);
      expect(href.startsWith('//')).toBe(false);
      const target = decodeURIComponent(href.split('redirect_url=')[1]);
      expect(target.startsWith('/')).toBe(true);
      expect(target.startsWith('//')).toBe(false);
      expect(target.endsWith(CART_PATH)).toBe(true);
    }
  });
});

describe('cart checkout auth guard', () => {
  it('redirects a resolved signed-out visitor to sign-in', () => {
    expect(checkoutNeedsSignIn(true, false)).toBe(true);
  });

  it('lets a resolved signed-in member and a still-loading session reach checkout()', () => {
    expect(checkoutNeedsSignIn(true, true)).toBe(false);
    expect(checkoutNeedsSignIn(false, false)).toBe(false);
    expect(checkoutNeedsSignIn(false, true)).toBe(false);
  });
});
