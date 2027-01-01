// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AcceptedOfferCartButton } from './accepted-offer-cart-button';
import type { AcceptedOfferCartSource } from '@/lib/offer-cart';
import { getCart, replaceCartLine, type CartItem } from '@/lib/cart-store';

vi.mock('next-intl', async () => (await import('@/lib/test-next-intl')).createNextIntlModuleMock());

const future = () => new Date(Date.now() + 3_600_000).toISOString();

function offer(overrides: Partial<AcceptedOfferCartSource> = {}): AcceptedOfferCartSource {
  return {
    id: 'offer-1',
    status: 'ACCEPTED',
    offerAmount: 80_000,
    counterAmount: 75_000,
    quantity: 2,
    expiresAt: future(),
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
      images: [{ url: 'https://example.test/stove.jpg', isPrimary: true }],
      seller: { id: 'seller-1', username: 'trailuser' },
    },
    ...overrides,
  };
}

const existingLine = (over: Partial<CartItem> = {}): CartItem => ({
  listingId: 'listing-1',
  title: 'Camp stove',
  price: 100_000,
  sellerId: 'seller-1',
  sellerUsername: 'trailuser',
  isFirearm: false,
  shippingMethods: ['COURIER', 'PRIVATE_ARRANGE'],
  quantity: 1,
  listingType: 'BUY_NOW',
  categorySlug: 'camping-outdoor--stoves-and-cooking',
  ...over,
});

beforeEach(() => localStorage.clear());
afterEach(() => cleanup());

describe('AcceptedOfferCartButton', () => {
  it('adds an accepted offer as a locked-price cart line and announces it', async () => {
    const onAdded = vi.fn();
    const source = offer();
    window.addEventListener('gg:added-to-cart', onAdded);
    render(<AcceptedOfferCartButton offer={source} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add to basket' }));

    await waitFor(() => expect(getCart()).toHaveLength(1));
    expect(getCart()[0]).toMatchObject({
      listingId: 'listing-1',
      price: 75_000,
      quantity: 2,
      offerId: 'offer-1',
      offerExpiresAt: source.expiresAt,
      categorySlug: 'camping-outdoor--stoves-and-cooking',
    });
    expect(onAdded).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('In basket ✓ — View cart')).toBeTruthy();
    window.removeEventListener('gg:added-to-cart', onAdded);
  });

  it('asks before replacing a listing already in the basket at its normal price', async () => {
    replaceCartLine(existingLine());
    const source = offer();
    render(<AcceptedOfferCartButton offer={source} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add to basket' }));

    expect(await screen.findByRole('dialog', { name: /Replace this item/i })).toBeTruthy();
    expect(getCart()[0].price).toBe(100_000);
    fireEvent.click(screen.getByRole('button', { name: 'Replace with accepted offer' }));

    await waitFor(() => expect(getCart()[0].price).toBe(75_000));
    expect(getCart()[0]).toMatchObject({
      offerId: 'offer-1',
      quantity: 2,
      offerExpiresAt: source.expiresAt,
    });
  });

  it('keeps the existing line when replacement is declined', async () => {
    replaceCartLine(existingLine());
    render(<AcceptedOfferCartButton offer={offer()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add to basket' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Keep current item' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(getCart()[0].price).toBe(100_000);
    expect(getCart()[0].offerId).toBeUndefined();
  });

  it('shows In basket for the same offer and no Add button', async () => {
    replaceCartLine(
      existingLine({
        price: 75_000,
        quantity: 2,
        offerId: 'offer-1',
        offerExpiresAt: offer().expiresAt,
      }),
    );
    render(<AcceptedOfferCartButton offer={offer()} />);
    expect(await screen.findByText('In basket ✓ — View cart')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add to basket' })).toBeNull();
  });

  it('refuses to add an expired accepted offer', () => {
    render(
      <AcceptedOfferCartButton
        offer={offer({ expiresAt: new Date(Date.now() - 60_000).toISOString() })}
      />,
    );
    expect(screen.getByRole('status').textContent).toMatch(/expired/i);
    expect(screen.queryByRole('button', { name: 'Add to basket' })).toBeNull();
  });
});
