import { describe, expect, it } from 'vitest';
import { isPwaMenuRoute, isTabRoute } from './shell-routes';

// Single-button Menu navigation (Phase 1 installed PWA + Phase 2 browser
// mobile <768px). The launcher is an allowlist: normal browsing destinations
// show it, focused flows and unknown paths do not. These tests pin both
// directions so a future refactor cannot quietly turn it into a blanket
// "everything with a shell" check.
describe('isPwaMenuRoute — single-button Menu launcher eligibility', () => {
  it('shows on the normal destinations the PWA menu points at', () => {
    for (const path of [
      '/',
      '/community',
      '/community/me',
      '/messages',
      '/wishlist',
      '/account',
      '/notifications',
      '/saved-searches',
      '/my/orders',
      '/my/listings',
      '/my/sales',
      '/my/offers',
      '/my/bids',
      '/my/earnings',
      '/dashboard',
      '/settings',
      '/profile',
      '/brands',
      '/support',
      '/faq',
      '/documents',
      '/bench',
      '/offers/received',
      '/licence-centre/tracking',
    ]) {
      expect(isPwaMenuRoute(path), path).toBe(true);
    }
  });

  it('shows on normal browsing subtrees, including a listing page', () => {
    for (const path of [
      '/category/camping',
      '/category/rifles',
      '/orders/order-123',
      '/brand/sako',
      '/sellers/seller-1',
      '/community/p/post-1',
      '/community/u/turbosnail',
      '/listings/cmueowvcc0003jkmxosjpctzr',
      '/cart',
    ]) {
      expect(isPwaMenuRoute(path), path).toBe(true);
    }
  });

  it('hides on focused money/sell/edit flows', () => {
    for (const path of [
      '/checkout/listing-1',
      '/checkout/offer/offer-1',
      '/checkout/complete',
      '/listings/new',
      '/listings/listing-1/edit',
      '/listings/listing-1/result',
      '/transactions/txn-1',
      '/transactions/txn-1/dealer-verification',
      '/kyc/verify',
      '/scan/handoff',
      '/licence-centre/tracking/app-1',
      '/licence-centre/renew',
      '/a/credential-token',
      '/v/verify-token',
      '/consent/token-1',
      '/witness/token-1',
      '/dealer-portal/token-1',
    ]) {
      expect(isPwaMenuRoute(path), path).toBe(false);
    }
  });

  it('fails closed for chromeless, admin, auth, statutory and unknown routes', () => {
    for (const path of [
      '/admin',
      '/admin/people',
      '/sign-in',
      '/sign-up',
      '/offline',
      '/witness',
      '/consent',
      '/some-unknown-page',
      '/listings',
      '/listings/listing-1/photos',
      '/foo/bar',
      '',
      null,
    ]) {
      expect(isPwaMenuRoute(path), String(path)).toBe(false);
    }
  });

  it('keeps the legacy tab-bar allowlist function intact', () => {
    expect(isTabRoute('/')).toBe(true);
    expect(isTabRoute('/my/orders')).toBe(true);
    expect(isTabRoute('/category/camping')).toBe(true);
    expect(isTabRoute('/cart')).toBe(false);
    expect(isTabRoute('/checkout/listing-1')).toBe(false);
    expect(isTabRoute('/some-unknown-page')).toBe(false);
  });

  it('covers every tab route, so retiring the five-tab bar never strands a route', () => {
    // Phase 2: the five-tab bar is CSS-hidden on browser mobile; every route
    // that used to show it must now show the single-button Menu instead.
    for (const path of [
      '/',
      '/wishlist',
      '/my/orders',
      '/account',
      '/community',
      '/messages',
      '/category/camping',
      '/orders/order-123',
    ]) {
      expect(isTabRoute(path), path).toBe(true);
      expect(isPwaMenuRoute(path), path).toBe(true);
    }
  });
});
