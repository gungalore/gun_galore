// @vitest-environment jsdom
//
// The home/browse listing card in Afrikaans: card labels live in the
// ListingCard message namespace, and the auction plural must not fall back to
// an English "bid/bids" phrase.
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { ListingCard } from './listing-card';
import type { Listing } from '@/lib/types';
import afMessages from '@/messages/af.json';

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href?: unknown;
    children?: React.ReactNode;
  }) => (
    <a href={typeof href === 'string' ? href : ''} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock('./wishlist-button', () => ({ WishlistButton: () => null }));
vi.mock('./user-badges', () => ({ UserBadges: () => null }));
vi.mock('./verification-badges', () => ({ VerificationBadges: () => null }));
vi.mock('./urgency-chip', () => ({ UrgencyChip: () => null }));
vi.mock('./seller-rating', () => ({ SellerRating: () => null }));
vi.mock('./saved-count', () => ({ SavedCount: () => null }));
vi.mock('./item-distance', () => ({ default: () => null }));

vi.mock('@/lib/use-countdown', () => ({
  useCountdown: () => 2 * 60 * 60 * 1000,
  formatCountdown: () => '2u',
}));

function makeListing(overrides: Partial<Listing> = {}): Listing {
  return {
    id: 'listing-qa',
    title: 'Tent',
    description: '',
    price: 150000,
    listingType: 'AUCTION',
    currentBid: 100000,
    compareAtPriceZarCents: null,
    bidCount: 2,
    endTime: '2030-01-01T00:00:00.000Z',
    condition: 'GOOD',
    publicLocality: 'Kaapstad',
    province: 'WESTERN_CAPE',
    images: [],
    video: null,
    trackInventory: false,
    quantityAvailable: 0,
    acceptsOffers: true,
    _count: { wishlistedBy: 0 },
    seller: {
      id: 'seller-1',
      userId: 'user-1',
      username: 'verkoper',
      sellerTier: 'TRUSTED',
      subscriptionTier: 'FREE',
      isVerifiedExpert: false,
      averageRating: 4.6,
      _count: { ratingsReceived: 2 },
      verification: {
        phoneVerified: true,
        emailVerified: true,
        identityVerified: true,
      },
    },
    ...overrides,
  } as unknown as Listing;
}

function renderCard(listing: Listing) {
  return render(
    <NextIntlClientProvider locale="af" messages={afMessages}>
      <ListingCard listing={listing} />
    </NextIntlClientProvider>,
  );
}

describe('ListingCard in Afrikaans', () => {
  it('renders auction state, bid plural and condition in Afrikaans', () => {
    renderCard(makeListing());

    expect(screen.getByText('VEILING')).toBeInTheDocument();
    expect(screen.getByText('2 biedinge')).toBeInTheDocument();
    expect(screen.getByText('Goed')).toBeInTheDocument();
    expect(screen.getByText('Geen foto')).toBeInTheDocument();
    expect(screen.getByText('Veiling')).toBeInTheDocument();
    expect(screen.getByText('Eindig oor 2u')).toBeInTheDocument();
  });

  it('uses the singular bid and Beginbod when there are no bids', () => {
    renderCard(makeListing({ bidCount: 1 }));
    expect(screen.getByText('1 bod')).toBeInTheDocument();

    renderCard(makeListing({ bidCount: 0, currentBid: null }));
    expect(screen.getByText('Beginbod')).toBeInTheDocument();
  });

  it('uses the approved offer wording for a listing with no price', () => {
    renderCard(
      makeListing({
        listingType: 'BUY_NOW',
        price: null,
        currentBid: null,
        bidCount: 0,
      }),
    );
    expect(screen.getByText('Maak ’n aanbod')).toBeInTheDocument();
    expect(screen.getByText('Markplek')).toBeInTheDocument();
  });
});
