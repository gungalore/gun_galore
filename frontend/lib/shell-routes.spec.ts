import { describe, expect, it } from 'vitest';
import {
  activeTabForPath,
  homeSearchHref,
  isPwaMenuRoute,
  isTabRoute,
} from './shell-routes';

// Mobile dock + Menu sheet eligibility (browser mobile <768px and the
// installed standalone app). The allowlist is shared by the restored five-tab
// bar (components/bottom-tab-bar.tsx) and the Menu sheet
// (components/pwa/pwa-menu-nav.tsx): normal browsing destinations get the dock,
// focused flows and unknown paths do not. These tests pin both directions so a
// future refactor cannot quietly turn it into a blanket "everything with a
// shell" check.
describe('isPwaMenuRoute — mobile dock / Menu sheet eligibility', () => {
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

  it('covers every legacy tab route, so the restored dock never strands a route', () => {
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

  it('accepts locale-prefixed paths for the same allowlist', () => {
    for (const path of [
      '/af',
      '/af/',
      '/af/account',
      '/af/my/orders',
      '/af/listings/listing-1',
    ]) {
      expect(isPwaMenuRoute(path), path).toBe(true);
    }
    for (const path of [
      '/af/listings/new',
      '/af/checkout/listing-1',
      '/af/consent/token-1',
    ]) {
      expect(isPwaMenuRoute(path), path).toBe(false);
    }
  });
});

describe('activeTabForPath — the five-tab dock active state', () => {
  it('lights Home on the browse surfaces and listing detail', () => {
    for (const path of [
      '/',
      '/category/camping',
      '/category/camping/gear',
      '/brand/sako',
      '/sellers/seller-1',
      '/listings/cmueowvcc0003jkmxosjpctzr',
      '/community',
      '/community/p/post-1',
      '/cart',
      '/brands',
    ]) {
      expect(activeTabForPath(path), path).toBe('home');
    }
  });

  it('keeps focused listing edit/result routes out of Home', () => {
    expect(activeTabForPath('/listings/listing-1/edit')).toBeNull();
    expect(activeTabForPath('/listings/listing-1/result')).toBeNull();
  });

  it('lights Messages on the inbox subtree', () => {
    expect(activeTabForPath('/messages')).toBe('messages');
    expect(activeTabForPath('/messages/thread-1')).toBe('messages');
  });

  it('maps the sell wizard to Sell (the dock itself is hidden there)', () => {
    expect(activeTabForPath('/listings/new')).toBe('sell');
    expect(activeTabForPath('/listings/new/photos')).toBe('sell');
    expect(isPwaMenuRoute('/listings/new')).toBe(false);
  });

  it('lights Orders on both order lists and order detail', () => {
    for (const path of ['/my/orders', '/my/orders/order-1', '/orders/order-123']) {
      expect(activeTabForPath(path), path).toBe('orders');
    }
  });

  it('lights Account on account-owned routes', () => {
    for (const path of [
      '/account',
      '/notifications',
      '/settings',
      '/profile',
      '/wishlist',
      '/saved-searches',
      '/my/listings',
      '/my/listings/archive',
      '/my/sales',
      '/my/offers',
      '/my/bids',
      '/my/earnings',
      '/offers/received',
      '/dashboard',
      '/documents',
      '/bench',
      '/motivations',
      '/licence-centre',
      '/licence-centre/tracking',
      '/support',
      '/faq',
      '/shipping',
      '/value',
    ]) {
      expect(activeTabForPath(path), path).toBe('account');
    }
  });

  it('strips a locale prefix before mapping the active tab', () => {
    expect(activeTabForPath('/af')).toBe('home');
    expect(activeTabForPath('/af/')).toBe('home');
    expect(activeTabForPath('/af/account')).toBe('account');
    expect(activeTabForPath('/af/my/orders')).toBe('orders');
    expect(activeTabForPath('/af/messages')).toBe('messages');
    expect(activeTabForPath('/af/listings/listing-1')).toBe('home');
  });

  it('returns null for unknown and empty paths', () => {
    for (const path of ['', null, '/some-unknown-page', '/checkout/listing-1']) {
      expect(activeTabForPath(path), String(path)).toBeNull();
    }
  });
});

describe('homeSearchHref — the search action destination', () => {
  it('targets the canonical home search field', () => {
    expect(homeSearchHref('/settings')).toBe('/?focus=search');
    expect(homeSearchHref(null)).toBe('/?focus=search');
  });

  it('keeps an Afrikaans visitor under /af', () => {
    expect(homeSearchHref('/af/settings')).toBe('/af?focus=search');
    expect(homeSearchHref('/af')).toBe('/af?focus=search');
  });
});
