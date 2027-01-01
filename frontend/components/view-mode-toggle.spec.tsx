// @vitest-environment jsdom
//
// The top switch is two buying surfaces on the DESKTOP (operator, 2026-12-08):
// Marketplace and Auction. The mobile/PWA chrome passes `showCommunity`, which
// adds /community as the third destination because the split does not exist
// there. What this spec pins:
//   * the default is exactly two destinations, with the URLs the rest of the
//     app expects, and no Community segment;
//   * `showCommunity` adds exactly the Community segment, pointing at
//     /community, and marks it active there;
//   * the active segment follows `listingType=AUCTION` on "/" and is
//     Marketplace everywhere else;
//   * the one split-specific job: when the split is on screen and collapsed on
//     the Community side, a buy link restores the buying pane before it
//     navigates (the link is never prevented); the Community link does not.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

const nav = vi.hoisted(() => ({ path: '/', search: '' }));

vi.mock('next/navigation', () => ({
  usePathname: () => nav.path,
  useSearchParams: () => new URLSearchParams(nav.search),
}));

// A plain anchor: the real next/link would try to navigate on the clicks this
// spec dispatches, which jsdom cannot do. The onClick is still forwarded, which
// is the only part under test.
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

vi.mock('@/lib/motivation-busy', () => ({
  useMotivationBusy: () => false,
}));

vi.mock('next-intl', async () => {
  const en = (await import('@/messages/en.json')).default as unknown as Record<
    string,
    Record<string, string>
  >;
  return {
    useTranslations:
      (namespace: string) =>
      (key: string): string =>
        en[namespace]?.[key] ?? key,
  };
});

import { ViewModeToggle } from './view-mode-toggle';
import { SPLIT_QUERY, readSplitFocus, setSplitFocus } from '@/lib/split-focus';
import {
  readSplitCollapsed,
  setSplitCollapsed,
} from '@/lib/split-collapse';

function setWide(wide: boolean): void {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: wide && query === SPLIT_QUERY,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }));
}

function reset(): void {
  nav.path = '/';
  nav.search = '';
  delete document.documentElement.dataset.splitFocus;
  delete document.documentElement.dataset.standalone;
  window.localStorage.clear();
  setSplitCollapsed(false);
}

beforeEach(reset);
afterEach(() => {
  vi.unstubAllGlobals();
  reset();
});

describe('ViewModeToggle', () => {
  it('renders exactly Marketplace and Auction, with no Community segment', () => {
    render(<ViewModeToggle />);

    const links = screen.getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual([
      'Marketplace',
      'Auction',
    ]);
    expect(
      screen.getByRole('link', { name: 'Marketplace' }).getAttribute('href'),
    ).toBe('/?listingType=BUY_NOW');
    expect(
      screen.getByRole('link', { name: 'Auction' }).getAttribute('href'),
    ).toBe('/?listingType=AUCTION');
    expect(screen.queryByRole('link', { name: 'Community' })).toBeNull();
  });

  it('marks Marketplace active on the landing page', () => {
    render(<ViewModeToggle />);
    expect(
      screen.getByRole('link', { name: 'Marketplace' }).getAttribute(
        'aria-current',
      ),
    ).toBe('page');
    expect(
      screen.getByRole('link', { name: 'Auction' }).getAttribute('aria-current'),
    ).toBeNull();
  });

  it('marks Auction active on the auction surface', () => {
    nav.search = 'listingType=AUCTION';
    render(<ViewModeToggle />);
    expect(
      screen.getByRole('link', { name: 'Auction' }).getAttribute('aria-current'),
    ).toBe('page');
    expect(
      screen.getByRole('link', { name: 'Marketplace' }).getAttribute(
        'aria-current',
      ),
    ).toBeNull();
  });

  it('marks Marketplace active everywhere else, including /community', () => {
    nav.path = '/community';
    render(<ViewModeToggle />);
    expect(
      screen.getByRole('link', { name: 'Marketplace' }).getAttribute(
        'aria-current',
      ),
    ).toBe('page');
  });

  it('adds exactly the Community segment for the mobile/PWA variant', () => {
    render(<ViewModeToggle showCommunity />);

    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual([
      'Marketplace',
      'Auction',
      'Community',
    ]);
    expect(
      screen.getByRole('link', { name: 'Community' }).getAttribute('href'),
    ).toBe('/community');
  });

  it('marks Community active on /community only in the mobile/PWA variant', () => {
    nav.path = '/community';
    const { rerender } = render(<ViewModeToggle />);
    expect(
      screen.getByRole('link', { name: 'Marketplace' }).getAttribute(
        'aria-current',
      ),
    ).toBe('page');

    rerender(<ViewModeToggle showCommunity />);
    expect(
      screen.getByRole('link', { name: 'Community' }).getAttribute(
        'aria-current',
      ),
    ).toBe('page');
    expect(
      screen.getByRole('link', { name: 'Marketplace' }).getAttribute(
        'aria-current',
      ),
    ).toBeNull();
  });

  it('does not restore the split from the Community link', () => {
    setWide(true);
    setSplitFocus('community');
    setSplitCollapsed(true);
    render(<ViewModeToggle showCommunity />);

    fireEvent.click(screen.getByRole('link', { name: 'Community' }));

    expect(readSplitCollapsed()).toBe(true);
    expect(readSplitFocus()).toBe('community');
  });

  it('restores the buying side before a buy link navigates from a collapsed split', () => {
    setWide(true);
    setSplitFocus('community');
    setSplitCollapsed(true);
    render(<ViewModeToggle />);

    const notPrevented = fireEvent.click(
      screen.getByRole('link', { name: 'Auction' }),
    );

    // The link still navigates — restoration happens first, not instead.
    expect(notPrevented).toBe(true);
    expect(readSplitCollapsed()).toBe(false);
    expect(readSplitFocus()).toBe('buy');
  });

  it('leaves the split alone when it is not collapsed', () => {
    setWide(true);
    setSplitFocus('community');
    setSplitCollapsed(false);
    render(<ViewModeToggle />);

    fireEvent.click(screen.getByRole('link', { name: 'Marketplace' }));

    expect(readSplitCollapsed()).toBe(false);
    expect(readSplitFocus()).toBe('community');
  });

  it('leaves the split alone below the split width', () => {
    setWide(false);
    setSplitFocus('community');
    setSplitCollapsed(true);
    render(<ViewModeToggle />);

    fireEvent.click(screen.getByRole('link', { name: 'Marketplace' }));

    expect(readSplitCollapsed()).toBe(true);
    expect(readSplitFocus()).toBe('community');
  });

  it('leaves a modified click alone so open-in-new-tab still works', () => {
    setWide(true);
    setSplitFocus('community');
    setSplitCollapsed(true);
    render(<ViewModeToggle />);

    fireEvent.click(screen.getByRole('link', { name: 'Marketplace' }), {
      metaKey: true,
    });

    expect(readSplitCollapsed()).toBe(true);
    expect(readSplitFocus()).toBe('community');
  });

  it('restores the split from a non-home page too, now that the split is site-wide', () => {
    setWide(true);
    nav.path = '/listings/abc';
    setSplitFocus('community');
    setSplitCollapsed(true);
    render(<ViewModeToggle />);

    fireEvent.click(screen.getByRole('link', { name: 'Marketplace' }));

    expect(readSplitCollapsed()).toBe(false);
    expect(readSplitFocus()).toBe('buy');
  });

  it('does not touch the split from a route without the shell', () => {
    setWide(true);
    nav.path = '/admin';
    setSplitFocus('community');
    setSplitCollapsed(true);
    render(<ViewModeToggle />);

    fireEvent.click(screen.getByRole('link', { name: 'Marketplace' }));

    expect(readSplitCollapsed()).toBe(true);
    expect(readSplitFocus()).toBe('community');
  });
});
