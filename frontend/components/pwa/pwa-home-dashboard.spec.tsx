// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { PwaHomeDashboard } from './pwa-home-dashboard';
import afMessages from '@/messages/af.json';

const hoisted = vi.hoisted(() => ({
  lastRoute: null as string | null,
  alerts: 0,
  counts: { '/messages': 0, '/my/orders': 0 } as Record<string, number>,
  getToken: vi.fn(async () => 'test-token' as string | null),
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

vi.mock('@/lib/auth', () => ({
  useUser: () => ({
    isLoaded: true,
    isSignedIn: true,
    user: { username: 'Jan', firstName: 'Jan' },
  }),
  useAuth: () => ({ getToken: hoisted.getToken }),
}));

vi.mock('@/lib/use-standalone', () => ({
  useStandalone: () => true,
}));

vi.mock('@/lib/pwa-last-route', () => ({
  readPwaLastRoute: () => hoisted.lastRoute,
}));

function renderDashboard() {
  return render(
    <NextIntlClientProvider locale="af" messages={afMessages}>
      <PwaHomeDashboard />
    </NextIntlClientProvider>,
  );
}

function mockApi() {
  const fetchMock = vi.fn(async (url: string) => {
    if (String(url).endsWith('/notifications/me/module-counts')) {
      return { ok: true, json: async () => hoisted.counts };
    }
    if (String(url).endsWith('/notifications/me/active-count')) {
      return { ok: true, json: async () => ({ total: hoisted.alerts }) };
    }
    return { ok: false, json: async () => ({}) };
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

beforeEach(() => {
  hoisted.lastRoute = null;
  hoisted.alerts = 0;
  hoisted.counts = { '/messages': 0, '/my/orders': 0 };
  hoisted.getToken.mockResolvedValue('test-token');
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('PwaHomeDashboard in Afrikaans', () => {
  it('translates the greeting, lead, three action tiles and the single browse link', async () => {
    const fetchMock = mockApi();
    renderDashboard();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

    expect(screen.getByText('ALL Outdoor-app')).toBeInTheDocument();
    expect(screen.getByText('Goed om jou te sien, Jan.')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Blaai deur die markplek, bestuur jou verkope en hou tred met boodskappe op een plek.',
      ),
    ).toBeInTheDocument();

    const actions = screen.getByRole('navigation', { name: 'Vinnige aksies' });
    expect(within(actions).getAllByRole('link')).toHaveLength(3);
    expect(
      within(actions).getByRole('link', { name: 'Verkoop ’n item' }),
    ).toHaveAttribute('href', '/listings/new');
    expect(
      within(actions).getByRole('link', { name: 'Boodskappe' }),
    ).toHaveAttribute('href', '/messages');
    expect(
      within(actions).getByRole('link', { name: 'Bestellings' }),
    ).toHaveAttribute('href', '/my/orders');

    // The old six-tile grid is gone: Auctions, Marketplace and Community are
    // no longer quick-action tiles.
    for (const dropped of ['Veilings', 'Markplek', 'Gemeenskap']) {
      expect(within(actions).queryByText(dropped)).toBeNull();
    }

    // Browse marketplace is one explicit link, not a fourth tile.
    const browse = screen.getByRole('link', {
      name: /Blaai deur die markplek/,
    });
    expect(browse).toHaveAttribute('href', '/?listingType=BUY_NOW');
    expect(within(browse).getByText('Koop teen die advertensieprys')).toBeInTheDocument();
  });

  it('keeps the Continue card as the primary link when there is a last route', async () => {
    hoisted.lastRoute = '/listings/abc';
    const fetchMock = mockApi();
    renderDashboard();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

    const continueCard = screen.getByRole('link', {
      name: /Gaan voort waar jy opgehou het/,
    });
    expect(continueCard).toHaveAttribute('href', '/listings/abc');
    const quickActions = screen.getByRole('navigation', { name: 'Vinnige aksies' });
    expect(
      continueCard.compareDocumentPosition(quickActions) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('shows one Needs attention row with the unresolved alert count', async () => {
    hoisted.alerts = 3;
    hoisted.counts = { '/messages': 2, '/my/orders': 1 };
    const fetchMock = mockApi();
    renderDashboard();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

    const attention = await screen.findByRole('link', { name: /Verg aandag/ });
    expect(attention).toHaveAttribute('href', '/notifications');
    expect(within(attention).getByText('3')).toBeInTheDocument();

    // Message/order counts stay badges on their tiles; there is no second
    // activity list repeating them.
    const actions = screen.getByRole('navigation', { name: 'Vinnige aksies' });
    expect(within(actions).getByRole('link', { name: /Boodskappe/ })).toHaveTextContent('2');
    expect(within(actions).getByRole('link', { name: /Bestellings/ })).toHaveTextContent('1');
    expect(screen.queryByText('boodskapopdaterings')).toBeNull();
    expect(screen.queryByText('Jou aktiwiteit')).toBeNull();
    expect(
      screen
        .getAllByRole('link')
        .filter((link) => link.getAttribute('href') === '/notifications'),
    ).toHaveLength(1);
  });

  it('hides the Needs attention row when there are no unresolved alerts', async () => {
    hoisted.alerts = 0;
    hoisted.counts = { '/messages': 2, '/my/orders': 0 };
    const fetchMock = mockApi();
    renderDashboard();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

    expect(screen.queryByRole('link', { name: /Verg aandag/ })).toBeNull();
    expect(screen.queryByText('Verg aandag')).toBeNull();
    const actions = screen.getByRole('navigation', { name: 'Vinnige aksies' });
    expect(within(actions).getByRole('link', { name: /Boodskappe/ })).toHaveTextContent('2');
  });
});
