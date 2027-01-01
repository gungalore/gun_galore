// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/en.json';
import { AccountGroups, groupKeyForHash } from './account-groups';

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

vi.mock('@/lib/use-wishlist', () => ({
  useWishlist: () => ({ ready: true, count: 3 }),
}));

const countByHref: Record<string, number> = {
  '/notifications': 2,
  '/messages': 1,
  '/my/orders': 1,
  '/offers/received': 4,
};

const statsByHref: Record<string, string | null> = {
  '/my/listings': '2 active · 1 draft',
  '/my/bids': '3 open',
  '/offers/received': '4 need your answer',
};

function renderGroups() {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <AccountGroups
        countByHref={countByHref}
        statsByHref={statsByHref}
      />
    </NextIntlClientProvider>,
  );
}

const COLLAPSED_GROUPS = [
  'Buying',
  'Shipping',
  'Armory',
  'Selling',
  'Account',
  'Community',
  'Help',
];

beforeEach(() => {
  window.history.replaceState(null, '', '/account');
});

afterEach(() => {
  window.history.replaceState(null, '', '/account');
});

describe('AccountGroups', () => {
  it('opens Inbox by default and collapses the other seven groups', () => {
    renderGroups();

    expect(screen.getAllByRole('button')).toHaveLength(8);
    const inbox = screen.getByRole('button', { name: /^Inbox/ });
    expect(inbox).toHaveAttribute('aria-expanded', 'true');
    const inboxPanel = document.getElementById(
      inbox.getAttribute('aria-controls')!,
    );
    expect(inboxPanel).not.toBeNull();
    expect(inboxPanel).not.toHaveAttribute('hidden');

    // The two Inbox destinations are visible and routable.
    expect(
      screen.getByRole('link', { name: /Notifications/ }),
    ).toHaveAttribute('href', '/notifications');
    expect(screen.getByRole('link', { name: /Messages/ })).toHaveAttribute(
      'href',
      '/messages',
    );

    for (const label of COLLAPSED_GROUPS) {
      const heading = screen.getByRole('button', {
        name: new RegExp(`^${label}`),
      });
      expect(heading, label).toHaveAttribute('aria-expanded', 'false');
      const panel = document.getElementById(
        heading.getAttribute('aria-controls')!,
      );
      expect(panel, label).not.toBeNull();
      expect(panel, label).toHaveAttribute('hidden');
    }

    // Rows in collapsed groups are not exposed to the accessibility tree.
    expect(screen.queryByRole('link', { name: /Orders/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /Wishlist/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /Listings/ })).toBeNull();
  });

  it('toggles a group open and closed and reveals its existing rows', () => {
    renderGroups();

    const buying = screen.getByRole('button', { name: /^Buying/ });
    expect(buying).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(buying);
    expect(buying).toHaveAttribute('aria-expanded', 'true');
    const buyingPanel = document.getElementById(
      buying.getAttribute('aria-controls')!,
    );
    expect(buyingPanel).not.toHaveAttribute('hidden');

    for (const [label, href] of [
      ['Orders', '/my/orders'],
      ['Offers made', '/my/offers'],
      ['Bids', '/my/bids'],
      ['Wishlist', '/wishlist'],
      ['Saved searches', '/saved-searches'],
    ] as const) {
      expect(
        screen.getByRole('link', { name: new RegExp(label) }),
        label,
      ).toHaveAttribute('href', href);
    }

    // Collapsing again hides the rows.
    fireEvent.click(buying);
    expect(buying).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('link', { name: /Orders/ })).toBeNull();

    // And Inbox can be closed too.
    const inbox = screen.getByRole('button', { name: /^Inbox/ });
    fireEvent.click(inbox);
    expect(inbox).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('link', { name: /Notifications/ })).toBeNull();
  });

  it('keeps row counts, urgent group badges, stat totals and the wishlist count', () => {
    renderGroups();

    const inbox = screen.getByRole('button', { name: /^Inbox/ });
    // Group heading urgency = 2 notifications + 1 message.
    expect(within(inbox).getByText('3')).toBeInTheDocument();
    expect(
      within(screen.getByRole('link', { name: /Notifications/ })).getByText('2'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('link', { name: /Messages/ })).getByText('1'),
    ).toBeInTheDocument();

    // Collapsed headings already carry their stat totals and badges.
    const buying = screen.getByRole('button', { name: /^Buying/ });
    expect(within(buying).getByText('3 open')).toBeInTheDocument();
    expect(within(buying).getByText('1')).toBeInTheDocument();
    const selling = screen.getByRole('button', { name: /^Selling/ });
    expect(
      within(selling).getByText('2 active · 1 draft · 4 need your answer'),
    ).toBeInTheDocument();
    expect(within(selling).getByText('4')).toBeInTheDocument();

    // Expanded rows keep their own stat line and urgent pill.
    fireEvent.click(buying);
    const bids = screen.getByRole('link', { name: /^Bids/ });
    expect(within(bids).getByText('3 open')).toBeInTheDocument();
    expect(
      within(screen.getByRole('link', { name: /^Orders/ })).getByText('1'),
    ).toBeInTheDocument();
    // Wishlist keeps its neutral live count (3) instead of an urgent pill.
    expect(
      within(screen.getByRole('link', { name: /^Wishlist/ })).getByText('3'),
    ).toBeInTheDocument();

    fireEvent.click(selling);
    const listings = screen.getByRole('link', { name: /^Listings/ });
    expect(listings).toHaveAttribute('href', '/my/listings');
    expect(within(listings).getByText('2 active · 1 draft')).toBeInTheDocument();
    const offersReceived = screen.getByRole('link', {
      name: /^Offers received/,
    });
    expect(within(offersReceived).getByText('4')).toBeInTheDocument();
    expect(
      within(offersReceived).getByText('4 need your answer'),
    ).toBeInTheDocument();
  });

  it('auto-opens the group containing the item location.hash points at', () => {
    window.history.replaceState(null, '', '/account#start-page');
    renderGroups();

    const account = screen.getByRole('button', { name: /^Account/ });
    expect(account).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('link', { name: /^Start page/ })).toHaveAttribute(
      'href',
      '/account#start-page',
    );
    // Inbox stays open; unrelated groups remain closed.
    expect(screen.getByRole('button', { name: /^Inbox/ })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(screen.getByRole('button', { name: /^Buying/ })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
  });

  it('opens a collapsed group when the hash changes to one of its rows', () => {
    renderGroups();

    const selling = screen.getByRole('button', { name: /^Selling/ });
    expect(selling).toHaveAttribute('aria-expanded', 'false');

    act(() => {
      window.history.replaceState(null, '', '/account#account-row-my-listings');
      window.dispatchEvent(new Event('hashchange'));
    });

    expect(selling).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('link', { name: /^Listings/ })).toHaveAttribute(
      'href',
      '/my/listings',
    );
  });

  it('resolves item hashes to groups and ignores unrelated hashes', () => {
    expect(groupKeyForHash('#start-page')).toBe('account');
    expect(groupKeyForHash('#account-row-my-orders')).toBe('buying');
    expect(groupKeyForHash('#/messages')).toBe('inbox');
    expect(groupKeyForHash('#sale-deadlines')).toBeNull();
    expect(groupKeyForHash('')).toBeNull();
  });
});
