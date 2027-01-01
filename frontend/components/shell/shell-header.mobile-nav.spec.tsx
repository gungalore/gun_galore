// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import enMessages from '@/messages/en.json';
import { ShellHeader } from './shell-header';

// Mobile/standalone header integration for the restored dock + Menu sheet:
//   • ROOT leaves (/, /account) carry the More trigger but no search action
//     (the search row already sits on the searchable root screens);
//   • PUSH screens carry both Search and More, and Search is the locale-aware
//     home-search destination;
//   • focused flows (checkout etc.) stay Back + title only;
//   • the visible search row is unchanged on /, /community and /category/*.

const nav = vi.hoisted(() => ({ path: '/' }));

vi.mock('next/navigation', () => ({
  usePathname: () => nav.path,
  useRouter: () => ({ back: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}));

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

vi.mock('@/components/live-search', () => ({
  LiveSearch: () => <input type="search" aria-label="Search listings" />,
}));

vi.mock('@/components/view-mode-toggle', () => ({
  ViewModeToggle: () => <div data-testid="view-mode" />,
}));

vi.mock('@/components/theme-toggle', () => ({
  ThemeToggle: () => null,
}));

vi.mock('@/components/brand/Logo', () => ({
  Logo: () => <span data-testid="logo" />,
}));

vi.mock('@/components/shell/shell-step', () => ({
  ShellStepRow: () => null,
}));

vi.mock('@/lib/cart-store', () => ({
  useCart: () => [],
}));

vi.mock('@/lib/use-wishlist', () => ({
  useWishlist: () => ({ count: 0 }),
}));

beforeEach(() => {
  nav.path = '/';
});

function renderHeader() {
  return render(
    <NextIntlClientProvider locale="en" messages={enMessages}>
      <ShellHeader />
    </NextIntlClientProvider>,
  );
}

describe('ShellHeader — mobile More / Search actions', () => {
  it('ROOT home: shows More and keeps the existing search row', () => {
    nav.path = '/';
    renderHeader();

    expect(screen.getByRole('button', { name: 'More' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Search' })).toBeNull();
    expect(screen.getByLabelText('Search listings')).toBeInTheDocument();
  });

  it('ROOT account: shows More and no search row (search lives in the Menu)', () => {
    nav.path = '/account';
    renderHeader();

    expect(screen.getByRole('button', { name: 'More' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Search' })).toBeNull();
    expect(screen.queryByLabelText('Search listings')).toBeNull();
  });

  it('PUSH: shows Search and More, with Search aimed at the home field', () => {
    nav.path = '/settings';
    renderHeader();

    expect(screen.getByRole('button', { name: 'More' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Search' })).toHaveAttribute(
      'href',
      '/?focus=search',
    );
    expect(screen.getByRole('button', { name: 'Back' })).toBeInTheDocument();
  });

  it('PUSH under /af: Search stays in Afrikaans', () => {
    nav.path = '/af/settings';
    renderHeader();

    expect(screen.getByRole('link', { name: 'Search' })).toHaveAttribute(
      'href',
      '/af?focus=search',
    );
    expect(screen.getByRole('button', { name: 'More' })).toBeInTheDocument();
  });

  it('PUSH on a listing detail keeps the mobile actions', () => {
    nav.path = '/listings/cmueowvcc0003jkmxosjpctzr';
    renderHeader();

    expect(screen.getByRole('button', { name: 'More' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Search' })).toBeInTheDocument();
  });

  it('focused flows keep Back + title only', () => {
    nav.path = '/checkout/listing-1';
    renderHeader();

    expect(screen.queryByRole('button', { name: 'More' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Search' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Back' })).toBeInTheDocument();
  });

  it('keeps the search row on /community and /category/*', () => {
    nav.path = '/community';
    const community = renderHeader();
    expect(screen.getByLabelText('Search listings')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Search' })).toBeNull();
    community.unmount();

    nav.path = '/category/camping';
    renderHeader();
    expect(screen.getByLabelText('Search listings')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Search' })).toBeInTheDocument();
  });
});
