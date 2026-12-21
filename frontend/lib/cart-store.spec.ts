// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  getCart,
  refreshCartCategory,
  replaceCartLine,
  type CartItem,
} from './cart-store';

const base: CartItem = {
  listingId: 'l-1',
  title: 'Camp stove',
  price: 100_000,
  sellerId: 'seller-1',
  sellerUsername: 'trailuser',
  isFirearm: false,
  shippingMethods: ['COURIER', 'PRIVATE_ARRANGE'],
  quantity: 1,
};

beforeEach(() => localStorage.clear());

describe('cart category backfill', () => {
  it('adds categorySlug to a legacy row once and preserves everything else', () => {
    localStorage.setItem('gg:cart', JSON.stringify([base]));
    refreshCartCategory('l-1', 'camping-outdoor--tents');
    expect(getCart()[0]).toEqual({ ...base, categorySlug: 'camping-outdoor--tents' });
  });

  it('never changes an existing category or an accepted-offer line', () => {
    const offerLine = { ...base, offerId: 'offer-1', offerExpiresAt: '2026-12-19T12:00:00.000Z' };
    localStorage.setItem('gg:cart', JSON.stringify([offerLine]));
    refreshCartCategory('l-1', 'optics--rifle-scopes');
    expect(getCart()[0]).toEqual(offerLine);
  });

  it('replaces an existing listing line only when explicitly called', () => {
    localStorage.setItem('gg:cart', JSON.stringify([base, { ...base, listingId: 'l-2' }]));
    const accepted = {
      ...base,
      price: 75_000,
      quantity: 2,
      offerId: 'offer-1',
      offerExpiresAt: '2026-12-19T12:00:00.000Z',
    };
    replaceCartLine(accepted);
    expect(getCart()).toHaveLength(2);
    expect(getCart().find((i) => i.listingId === 'l-1')).toEqual(accepted);
    expect(getCart().find((i) => i.listingId === 'l-2')).toEqual({ ...base, listingId: 'l-2' });
  });
});
