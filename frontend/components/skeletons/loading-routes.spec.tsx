// @vitest-environment jsdom
//
// Every route loading.tsx must render its own route-shaped skeleton (not the
// root fallback) with the translated status text. The server translator is
// mocked so the async server components can be invoked directly.

import type { ReactNode } from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import RootLoading from '@/app/loading';
import CategoryLoading from '@/app/category/[slug]/loading';
import ListingDetailLoading from '@/app/listings/[id]/loading';
import CartLoading from '@/app/cart/loading';
import CheckoutLoading from '@/app/checkout/[listingId]/loading';
import AccountLoading from '@/app/account/loading';
import DashboardLoading from '@/app/dashboard/loading';
import MessagesLoading from '@/app/messages/loading';

vi.mock('next-intl/server', () => ({
  getTranslations: vi.fn(async () => (key: string) =>
    key === 'loading' ? 'Loading…' : key,
  ),
}));

const LOADERS: Array<[route: string, load: () => Promise<ReactNode>, slot: string]> = [
  ['/', RootLoading, 'home-search'],
  ['/category/[slug]', CategoryLoading, 'category-chips'],
  ['/listings/[id]', ListingDetailLoading, 'listing-gallery'],
  ['/cart', CartLoading, 'cart-summary'],
  ['/checkout/[listingId]', CheckoutLoading, 'checkout-summary'],
  ['/account', AccountLoading, 'account-identity'],
  ['/dashboard', DashboardLoading, 'dashboard-list'],
  ['/messages', MessagesLoading, 'message-row'],
];

describe('route loading.tsx files', () => {
  it.each(LOADERS)(
    'renders the route-shaped, localised skeleton for %s',
    async (_route, load, expectedSlot) => {
      const { container } = render(await load());

      expect(screen.getByRole('status')).toHaveTextContent('Loading…');
      expect(screen.getByRole('main')).toHaveAttribute('aria-busy', 'true');
      expect(
        container.querySelector(`[data-skeleton="${expectedSlot}"]`),
      ).not.toBeNull();
    },
  );
});
