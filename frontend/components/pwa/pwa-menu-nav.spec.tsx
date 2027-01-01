// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import enMessages from '@/messages/en.json';
import { PwaMenuNav } from './pwa-menu-nav';
import { PwaMenuTrigger } from './pwa-menu-trigger';
import { PWA_MENU_OPEN_EVENT, PWA_SEARCH_FOCUS_EVENT } from './pwa-menu-events';

// The Menu sheet is opened from the header More button, never from a bottom
// launcher. These tests pin that contract:
//   • only the header trigger renders when the sheet is closed;
//   • the trigger opens the one shared dialog and marks the current destination
//     with aria-current;
//   • Escape / Close dismiss it and focus returns to the trigger;
//   • Search closes the sheet and targets the home search field (locale-aware),
//     or asks an already-mounted home field to focus;
//   • an ineligible route refuses to open.

const nav = vi.hoisted(() => ({
  path: '/account',
  push: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  usePathname: () => nav.path,
  useRouter: () => ({
    push: nav.push,
    replace: vi.fn(),
    back: vi.fn(),
  }),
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
  SignInButton: ({ children }: { children?: React.ReactNode }) => (
    <>{children}</>
  ),
}));

vi.mock('@/components/shell/alerts-badge', () => ({
  useAlertsBadge: () => 0,
}));

vi.mock('@/lib/cart-store', () => ({
  useCart: () => [],
}));

vi.mock('@/lib/use-wishlist', () => ({
  useWishlist: () => ({ count: 0 }),
}));

vi.mock('@/components/bug-report/bug-report-context', () => ({
  useBugReport: () => ({ open: vi.fn() }),
}));

vi.mock('@/components/shell/shell-scroll', () => ({
  useScrollToTop: () => vi.fn(),
}));

vi.mock('@/components/install-discovery', () => ({
  InstallMenuAction: () => null,
}));

beforeEach(() => {
  nav.path = '/account';
  nav.push.mockReset();
  // jsdom's history.back() is a navigation stub; the sheet only needs the call.
  vi.spyOn(window.history, 'back').mockImplementation(() => {});
});

function renderShell() {
  return render(
    <NextIntlClientProvider locale="en" messages={enMessages}>
      <PwaMenuTrigger />
      <PwaMenuNav />
    </NextIntlClientProvider>,
  );
}

function openMenu() {
  const trigger = screen.getByRole('button', { name: 'More' });
  trigger.focus();
  fireEvent.click(trigger);
  return { trigger, dialog: screen.getByRole('dialog', { name: 'Menu' }) };
}

describe('PwaMenuNav — More trigger and the single shared sheet', () => {
  it('renders no bottom launcher; only the header More trigger opens the sheet', () => {
    const { container } = renderShell();

    expect(container.querySelector('[data-pwa-menu-dock]')).toBeNull();
    expect(container.querySelector('.pwa-menu-launcher')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();

    const trigger = screen.getByRole('button', { name: 'More' });
    expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).not.toHaveAttribute('aria-controls');
    expect(screen.queryByRole('button', { name: 'Menu' })).toBeNull();
  });

  it('opens the sheet from More and marks the current destination', () => {
    nav.path = '/account';
    renderShell();
    const { trigger, dialog } = openMenu();

    expect(dialog).toHaveAttribute('id', 'pwa-menu-sheet');
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(trigger).toHaveAttribute('aria-controls', 'pwa-menu-sheet');
    expect(window.history.state).toMatchObject({ ggSheet: 'pwa-menu' });

    // The Account shortcut is current; Home and the Marketplace tile are not.
    expect(
      within(dialog).getByRole('link', { name: 'Account' }),
    ).toHaveAttribute('aria-current', 'page');
    expect(
      within(dialog).getByRole('link', { name: 'Home' }),
    ).not.toHaveAttribute('aria-current');
    expect(
      within(dialog).getByRole('link', { name: 'Browse marketplace' }),
    ).not.toHaveAttribute('aria-current');
  });

  it('marks Home and Marketplace current on the home route', () => {
    nav.path = '/';
    renderShell();
    const { dialog } = openMenu();

    expect(
      within(dialog).getByRole('link', { name: 'Home' }),
    ).toHaveAttribute('aria-current', 'page');
    expect(
      within(dialog).getByRole('link', { name: 'Browse marketplace' }),
    ).toHaveAttribute('aria-current', 'page');
  });

  it('closes on Escape and returns focus to the More trigger', () => {
    renderShell();
    const { trigger, dialog } = openMenu();
    expect(dialog).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(document.activeElement).toBe(trigger);
  });

  it('closes from the labelled Close control', () => {
    renderShell();
    const { dialog } = openMenu();
    // Both the drag handle and the X are labelled "Close menu"; either closes.
    fireEvent.click(
      within(dialog).getAllByRole('button', { name: 'Close menu' })[1],
    );
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes from the backdrop', () => {
    renderShell();
    const { dialog } = openMenu();
    fireEvent.click(dialog.parentElement as HTMLElement);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('renders the Search action in the sheet and targets the home field', () => {
    nav.path = '/account';
    renderShell();
    const { dialog } = openMenu();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Search' }));

    expect(nav.push).toHaveBeenCalledWith('/?focus=search');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps an Afrikaans visitor under /af when jumping to Search', () => {
    nav.path = '/af/account';
    renderShell();
    const { dialog } = openMenu();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Search' }));

    expect(nav.push).toHaveBeenCalledWith('/af?focus=search');
  });

  it('asks the already-mounted home field to focus instead of navigating', () => {
    nav.path = '/';
    const focusRequested = vi.fn();
    window.addEventListener(PWA_SEARCH_FOCUS_EVENT, focusRequested);
    renderShell();
    const { dialog } = openMenu();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Search' }));

    expect(focusRequested).toHaveBeenCalledTimes(1);
    expect(nav.push).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
    window.removeEventListener(PWA_SEARCH_FOCUS_EVENT, focusRequested);
  });

  it('refuses to open on an ineligible (focused-flow) route', () => {
    nav.path = '/checkout/listing-1';
    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <PwaMenuNav />
      </NextIntlClientProvider>,
    );

    window.dispatchEvent(new Event(PWA_MENU_OPEN_EVENT));

    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
