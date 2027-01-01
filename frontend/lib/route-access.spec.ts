import { describe, it, expect } from 'vitest';
import { routeAccess } from './route-access';

// The entrance gate is gone: public content is crawlable and open to everyone.
// What remains is the member-only boundary for private data and actions. The
// important checks are the PREFIX BOUNDARIES: '/a' or '/v' must never swallow
// a path that merely starts with the same letter, and only the exact trailing
// /edit segment belongs to the seller.
describe('routeAccess — public content vs member-only', () => {
  describe('public content and technical routes', () => {
    it.each([
      '/',
      '/about',
      '/terms',
      '/privacy',
      '/legal',
      '/listings/abc',
      '/listings/abc/result',
      '/listings/abc/edit-summary',
      '/category/camping-outdoor',
      '/brand/coleman',
      '/brands',
      '/sellers/abc',
      '/community',
      '/community/p/abc',
      '/community/u/someone',
      '/bench',
      '/licence-centre/tracking',
      '/motivation',
      '/faq',
      '/members/regulated-items',
      '/api/listings',
      '/admin/money',
      '/sign-in',
      '/sign-up',
      // Public: the cart lives in localStorage and a signed-out visitor may
      // review it. Only the checkout step needs an account.
      '/cart',
      '/cart/',
      '/verify-email',
      '/forgot-password',
      '/reset-password',
      '/offline',
      '/robots.txt',
      '/sitemap.xml',
      '/security.txt',
      '/.well-known/security.txt',
      '/coming-soon',
      '/a/abc123',
      '/witness/tok',
      '/consent/tok',
      '/dealer-portal/tok',
      '/licence-centre/print/book/tok',
      '/scan/handoff',
      '/scan/selftest',
      '/v/abc123',
      '/data-deletion',
      '/paia',
      '/gate',
      '/regions/unknown',
    ])('%s', (path) => {
      expect(routeAccess(path)).toBe('public');
    });
  });

  describe('member-only (needs a signed-in account)', () => {
    it.each([
      '/documents',
      '/licence-centre',
      '/licence-centre/applications',
      '/licence-centre/tracking/abc',
      '/account',
      '/account/complaints',
      '/settings',
      '/profile',
      '/my/orders',
      '/messages',
      '/notifications',
      '/wishlist',
      '/saved-searches',
      '/orders/abc',
      '/transactions/abc',
      '/offers',
      '/checkout/listing1',
      '/dashboard',
      '/shipping',
      '/value',
      '/kyc/verify',
      '/community/me',
      '/community/settings',
      '/listings/new',
      '/listings/abc/edit',
      '/listings/abc/edit/',
    ])('%s', (path) => {
      expect(routeAccess(path)).toBe('member-only');
    });

    it('does not treat a prefixed word as member-only', () => {
      expect(routeAccess('/accounting')).toBe('public');
      expect(routeAccess('/cartography')).toBe('public');
      // The edit pattern must match the whole trailing segment.
      expect(routeAccess('/listings/abc/edits')).toBe('public');
      expect(routeAccess('/listings/edit')).toBe('public');
    });
  });
});
