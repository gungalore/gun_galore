import { describe, expect, it } from 'vitest';
import {
  cartItemFromAcceptedOffer,
  isAcceptedBuyNowOffer,
  isOfferCartLine,
  offerCartRemaining,
  type AcceptedOfferCartSource,
} from './offer-cart';

const NOW = Date.parse('2026-12-18T12:00:00.000Z');
const FUTURE = '2026-12-18T14:30:00.000Z';

function offer(overrides: Partial<AcceptedOfferCartSource> = {}): AcceptedOfferCartSource {
  return {
    id: 'offer-1',
    status: 'ACCEPTED',
    offerAmount: 80_000,
    counterAmount: 75_000,
    quantity: 2,
    expiresAt: FUTURE,
    transactionId: null,
    listing: {
      id: 'listing-1',
      title: 'Camp stove',
      listingType: 'BUY_NOW',
      isFirearm: false,
      shippingMethods: ['COURIER', 'PRIVATE_ARRANGE'],
      collectionOnly: false,
      requiresPapers: false,
      category: { slug: 'camping-outdoor--stoves-and-cooking' },
      images: [{ url: 'https://example.test/secondary.jpg', isPrimary: false }, { url: 'https://example.test/primary.jpg', isPrimary: true }],
      seller: { id: 'seller-1', username: 'trailuser' },
    },
    ...overrides,
  };
}

describe('accepted-offer basket eligibility', () => {
  it('allows only accepted, unpaid, unexpired BUY_NOW offers', () => {
    expect(isAcceptedBuyNowOffer(offer(), NOW)).toBe(true);
    expect(isAcceptedBuyNowOffer(offer({ status: 'PENDING' }), NOW)).toBe(false);
    expect(isAcceptedBuyNowOffer(offer({ transactionId: 'tx-1' }), NOW)).toBe(false);
    expect(
      isAcceptedBuyNowOffer(
        offer({ listing: { ...offer().listing, listingType: 'AUCTION' } }),
        NOW,
      ),
    ).toBe(false);
    expect(
      isAcceptedBuyNowOffer(offer({ expiresAt: '2026-12-18T11:59:00.000Z' }), NOW),
    ).toBe(false);
  });
});

describe('cartItemFromAcceptedOffer', () => {
  it('carries the agreed per-unit price, locked quantity, expiry, category and seller', () => {
    const item = cartItemFromAcceptedOffer(offer());
    expect(item).toEqual({
      listingId: 'listing-1',
      title: 'Camp stove',
      price: 75_000,
      imageUrl: 'https://example.test/primary.jpg',
      sellerId: 'seller-1',
      sellerUsername: 'trailuser',
      isFirearm: false,
      shippingMethods: ['COURIER', 'PRIVATE_ARRANGE'],
      listingType: 'BUY_NOW',
      collectionOnly: false,
      requiresPapers: false,
      categorySlug: 'camping-outdoor--stoves-and-cooking',
      quantity: 2,
      offerId: 'offer-1',
      offerExpiresAt: FUTURE,
    });
  });

  it('uses the original offer amount when there was no counter', () => {
    expect(cartItemFromAcceptedOffer(offer({ counterAmount: null })).price).toBe(80_000);
  });

  it('treats a missing quantity as one and uses seller.userId when supplied', () => {
    const item = cartItemFromAcceptedOffer(
      offer({
        quantity: null,
        listing: { ...offer().listing, seller: { id: 'seller-id', userId: 'seller-user', username: null } },
      }),
    );
    expect(item.quantity).toBe(1);
    expect(item.sellerId).toBe('seller-user');
    expect(item.sellerUsername).toBe('Seller');
  });

  it('refuses auction offers', () => {
    expect(() =>
      cartItemFromAcceptedOffer(offer({ listing: { ...offer().listing, listingType: 'AUCTION' } })),
    ).toThrow(/Marketplace/);
  });
});

describe('basket deadline display', () => {
  it('reports a live countdown and the expired state', () => {
    expect(offerCartRemaining(FUTURE, NOW)).toEqual({ expired: false, label: '2h 30m left' });
    expect(offerCartRemaining('2026-12-18T11:00:00.000Z', NOW)).toEqual({
      expired: true,
      label: 'Offer expired',
    });
    expect(offerCartRemaining(null, NOW).label).toMatch(/unavailable/i);
  });

  it('recognises an offer line by its offerId', () => {
    expect(isOfferCartLine({ offerId: 'offer-1', offerExpiresAt: FUTURE })).toBe(true);
    expect(isOfferCartLine({ offerExpiresAt: FUTURE })).toBe(false);
  });
});
