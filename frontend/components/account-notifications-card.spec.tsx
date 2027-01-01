// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/en.json';
import type { NotificationItem } from '@/lib/notifications';
import { AccountNotificationsCard } from './account-notifications-card';

const routerRefresh = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: routerRefresh }),
}));

vi.mock('@/lib/auth', () => ({
  useAuth: () => ({ getToken: async () => 'test-token' }),
}));

function item(over: Partial<NotificationItem> = {}): NotificationItem {
  return {
    id: 'n1',
    category: 'SELLER',
    type: 'new_sale',
    title: 'You made a sale',
    body: 'Accept the sale within 48 hours.',
    url: '/transactions/tx1',
    iconKey: 'sold',
    linkedType: 'transaction',
    linkedId: 'tx1',
    dismissible: false,
    resolvedAt: null,
    resolvedBy: null,
    createdAt: new Date().toISOString(),
    ...over,
  };
}

function renderCard(items = [item()], total = items.length) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <AccountNotificationsCard items={items} total={total} />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  window.sessionStorage.clear();
  routerRefresh.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('AccountNotificationsCard', () => {
  it('clears just that notification through the per-row control and refreshes the page', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
    renderCard();

    fireEvent.click(
      screen.getByRole('button', { name: 'Clear this notification' }),
    );

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringMatching(/\/notifications\/me\/dismiss$/),
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer test-token',
          },
          body: JSON.stringify({ ids: ['n1'] }),
        },
      ),
    );
    await waitFor(() => expect(routerRefresh).toHaveBeenCalled());
    expect(screen.queryByText('You made a sale')).toBeNull();
    expect(
      screen.getByText('All clear — nothing needs your attention.'),
    ).toBeInTheDocument();
  });

  it('hides the notifications area for the browser session', () => {
    renderCard();

    fireEvent.click(
      screen.getByRole('button', { name: 'Hide notifications' }),
    );

    expect(
      screen.queryByRole('region', { name: 'Action required' }),
    ).toBeNull();
    expect(
      window.sessionStorage.getItem('gg-account-notifications-hidden'),
    ).toBe('1');
  });

  it('offers Hide on the all-clear state too', () => {
    renderCard([]);

    expect(
      screen.getByText('All clear — nothing needs your attention.'),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Hide notifications' }),
    );
    expect(
      screen.queryByText('All clear — nothing needs your attention.'),
    ).toBeNull();
  });

  it('keeps the Hide and per-row Clear targets at least 44px tall and preserves View all (total)', () => {
    renderCard([item()], 9);

    expect(
      screen.getByRole('button', { name: 'Hide notifications' }),
    ).toHaveStyle('min-height: 44px');
    expect(
      screen.getByRole('button', { name: 'Clear this notification' }),
    ).toHaveStyle('min-height: 44px');
    // The card shows at most the first rows, but "View all (total)" still
    // reports the full unresolved count.
    expect(
      screen.getByRole('link', { name: /View all \(9\)/ }),
    ).toHaveAttribute('href', '/notifications');
  });
});
