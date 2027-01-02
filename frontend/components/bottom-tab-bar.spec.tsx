// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { BottomTabBar } from './bottom-tab-bar';

// The visible five-tab mobile/standalone dock. The active-state table itself is
// unit-tested in lib/shell-routes.spec.ts; these assertions pin the rendered
// contract: the five labelled links, the current-tab marker, the Account
// alerts badge and the shared isPwaMenuRoute visibility allowlist (including
// focused flows that must keep the dock off-screen).

const nav = vi.hoisted(() => ({ path: '/' }));
const alerts = vi.hoisted(() => ({ count: 0 }));

vi.mock('next/navigation', () => ({
  usePathname: () => nav.path,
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

vi.mock('next/image', () => ({ default: () => null }));

vi.mock('@/lib/auth', () => ({
  useUser: () => ({ isSignedIn: false, user: null }),
  useClerk: () => ({ signOut: vi.fn() }),
  SignInButton: () => null,
}));

vi.mock('@/lib/cart-store', () => ({
  useCart: () => [],
}));

vi.mock('@/lib/use-wishlist', () => ({
  useWishlist: () => ({ count: 0 }),
}));

vi.mock('@/components/shell/alerts-badge', () => ({
  useAlertsBadge: () => alerts.count,
}));

vi.mock('@/lib/use-viewer-fetch', () => ({
  useViewerFetch: () => ({ viewerFetch: vi.fn(), isSignedIn: false }),
}));

vi.mock('@/components/push-opt-in-banner', () => ({
  PushToggleRow: () => null,
}));

vi.mock('@/lib/account-menu', () => ({
  AccountMenuList: () => null,
}));

beforeEach(() => {
  nav.path = '/';
  alerts.count = 0;
});

function primaryNav() {
  return screen.getByRole('navigation', { name: 'Primary' });
}

describe('BottomTabBar — restored five-tab dock', () => {
  it('renders the five labelled tabs in order with their destinations', () => {
    render(<BottomTabBar />);
    const bar = primaryNav();
    const links = within(bar).getAllByRole('link');

    expect(links).toHaveLength(5);
    expect(links.map((link) => link.getAttribute('aria-label'))).toEqual([
      'Home',
      'Messages',
      'Sell',
      'Orders',
      'Account',
    ]);
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/',
      '/messages',
      '/listings/new',
      '/my/orders',
      '/account',
    ]);
    // Labels are visible text, not icon-only controls.
    for (const label of ['Home', 'Messages', 'Sell', 'Orders', 'Account']) {
      expect(within(bar).getByText(label)).toBeInTheDocument();
    }
  });

  it('keeps every tab a ≥44px target in the 62px row', () => {
    render(<BottomTabBar />);
    const list = primaryNav().querySelector('ul');
    expect(list?.style.height).toBe('62px');
    for (const link of within(primaryNav()).getAllByRole('link')) {
      expect(link.style.display).toBe('block');
      expect(link.style.height).toBe('100%');
    }
    // The label scale moved from 10px to 11px so it stays legible at five-across.
    expect(screen.getByText('Home').parentElement?.style.fontSize).toBe('11px');
  });

  it.each([
    ['/', 'Home'],
    ['/category/camping', 'Home'],
    ['/listings/cmueowvcc0003jkmxosjpctzr', 'Home'],
    ['/brand/sako', 'Home'],
    ['/sellers/seller-1', 'Home'],
    ['/messages', 'Messages'],
    ['/my/orders', 'Orders'],
    ['/orders/order-123', 'Orders'],
    ['/settings', 'Account'],
    ['/notifications', 'Account'],
    ['/offers/received', 'Account'],
    ['/af/account', 'Account'],
    ['/af/category/camping', 'Home'],
  ])('lights %s on %s', (path, expected) => {
    nav.path = path;
    render(<BottomTabBar />);
    const links = within(primaryNav()).getAllByRole('link');
    const current = links.filter(
      (link) => link.getAttribute('aria-current') === 'page',
    );
    expect(current).toHaveLength(1);
    expect(current[0].getAttribute('aria-label')).toBe(expected);
  });

  it('shows the Account alerts badge from the shared badge provider', () => {
    alerts.count = 3;
    render(<BottomTabBar />);
    expect(
      screen.getByRole('link', { name: 'Account' }).querySelector('[aria-label="3 unresolved"]'),
    ).not.toBeNull();
  });

  it('hides while scrolling and returns after scrolling stops', () => {
    vi.useFakeTimers();
    try {
      render(<BottomTabBar />);
      const bar = primaryNav();
      expect(bar.getAttribute('data-tabbar-scrolling')).toBeNull();

      fireEvent.scroll(window);
      expect(bar.getAttribute('data-tabbar-scrolling')).toBe('true');

      // A second scroll inside the idle window keeps it hidden.
      act(() => {
        vi.advanceTimersByTime(100);
      });
      fireEvent.scroll(window);
      act(() => {
        vi.advanceTimersByTime(100);
      });
      expect(bar.getAttribute('data-tabbar-scrolling')).toBe('true');

      act(() => {
        vi.advanceTimersByTime(100);
      });
      expect(bar.getAttribute('data-tabbar-scrolling')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('also hears scrolling in the installed app shell pane', () => {
    vi.useFakeTimers();
    const pane = document.createElement('div');
    pane.setAttribute('data-shell-pane', '');
    document.body.appendChild(pane);
    try {
      render(<BottomTabBar />);
      const bar = primaryNav();

      // Scroll events do not bubble; the document capture listener catches the
      // non-window scroll container used by the installed app.
      fireEvent.scroll(pane);
      expect(bar.getAttribute('data-tabbar-scrolling')).toBe('true');

      act(() => {
        vi.advanceTimersByTime(180);
      });
      expect(bar.getAttribute('data-tabbar-scrolling')).toBeNull();
    } finally {
      vi.useRealTimers();
      pane.remove();
    }
  });

  it.each([
    '/checkout/listing-1',
    '/listings/new',
    '/listings/listing-1/edit',
    '/kyc/verify',
    '/some-unknown-page',
    '/witness',
  ])('renders no dock on focused/unknown route %s', (path) => {
    nav.path = path;
    const { container } = render(<BottomTabBar />);
    expect(container.querySelector('[data-shell-tabs]')).toBeNull();
    expect(screen.queryByRole('navigation', { name: 'Primary' })).toBeNull();
  });
});
