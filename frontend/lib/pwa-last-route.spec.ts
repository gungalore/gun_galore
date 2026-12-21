import { describe, expect, it } from 'vitest';
import { isSafePwaLastRoute } from './pwa-last-route';

describe('PWA last-route safety', () => {
  it.each([
    '/',
    '/account',
    '/listings/cabc123',
    '/category/optics?sort=newest',
    '/wishlist',
    '/community/p/abc',
    '/my/orders',
  ])('accepts ordinary browsing route %s', (route) => {
    expect(isSafePwaLastRoute(route)).toBe(true);
  });

  it.each([
    '',
    'https://evil.example/',
    '//evil.example/account',
    '/\\evil.example',
    '/checkout/abc',
    '/listings/new',
    '/listings/abc/edit',
    '/listings/abc/result',
    '/sign-in',
    '/kyc/verify',
    '/a/token-secret',
    '/v/token-secret',
    '/consent/token-secret',
    '/witness/token-secret',
    '/dealer-portal/token-secret',
    '/admin/money',
    '/offline',
    '/scan/handoff',
    '/report-a-bug',
    '/x'.repeat(600),
  ])('rejects sensitive, focus or external route %s', (route) => {
    expect(isSafePwaLastRoute(route)).toBe(false);
  });

  it('ignores non-string values', () => {
    expect(isSafePwaLastRoute(null)).toBe(false);
    expect(isSafePwaLastRoute(42)).toBe(false);
    expect(isSafePwaLastRoute({ pathname: '/account' })).toBe(false);
  });
});
