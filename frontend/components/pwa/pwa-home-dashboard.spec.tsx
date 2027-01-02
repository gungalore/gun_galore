// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { PwaHomeDashboard } from './pwa-home-dashboard';
import afMessages from '@/messages/af.json';

const hoisted = vi.hoisted(() => ({
  alerts: 0,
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

function renderDashboard() {
  return render(
    <NextIntlClientProvider locale="af" messages={afMessages}>
      <PwaHomeDashboard />
    </NextIntlClientProvider>,
  );
}

function mockApi() {
  const fetchMock = vi.fn(async (url: string) => {
    if (String(url).endsWith('/notifications/me/active-count')) {
      return { ok: true, json: async () => ({ total: hoisted.alerts }) };
    }
    return { ok: false, json: async () => ({}) };
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

beforeEach(() => {
  hoisted.alerts = 0;
  hoisted.getToken.mockResolvedValue('test-token');
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('PwaHomeDashboard in Afrikaans', () => {
  it('shows only the greeting and lead, with no Continue card, action tiles or Browse link', async () => {
    const fetchMock = mockApi();
    renderDashboard();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    expect(screen.getByText('ALL Outdoor-app')).toBeInTheDocument();
    expect(screen.getByText('Goed om jou te sien, Jan.')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Blaai deur die markplek, bestuur jou verkope en hou tred met boodskappe op een plek.',
      ),
    ).toBeInTheDocument();

    // The five-tab dock already owns these destinations. The installed home no
    // longer repeats them as quick-action tiles or a Browse marketplace row.
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(
      screen.queryByRole('link', { name: /Verkoop ’n item/ }),
    ).toBeNull();
    expect(screen.queryByRole('link', { name: /Boodskappe/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /Bestellings/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /Blaai deur die markplek/ })).toBeNull();
    expect(screen.queryByText(/Gaan voort waar jy opgehou het/)).toBeNull();
    expect(screen.queryByText('Koop teen die advertensieprys')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('fetches only the active alert count and shows one Needs attention row', async () => {
    hoisted.alerts = 3;
    const fetchMock = mockApi();
    renderDashboard();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    const attention = await screen.findByRole('link', { name: /Verg aandag/ });
    expect(attention).toHaveAttribute('href', '/notifications');
    expect(within(attention).getByText('3')).toBeInTheDocument();

    // The old module-counts fetch existed only for the free-action badges.
    const calledUrls = fetchMock.mock.calls.map((call) => String(call[0]));
    expect(calledUrls.some((url) => url.includes('/notifications/me/active-count'))).toBe(true);
    expect(calledUrls.some((url) => url.includes('module-counts'))).toBe(false);
    expect(calledUrls).toHaveLength(1);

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
    const fetchMock = mockApi();
    renderDashboard();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    expect(screen.queryByRole('link', { name: /Verg aandag/ })).toBeNull();
    expect(screen.queryByText('Verg aandag')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });
});
