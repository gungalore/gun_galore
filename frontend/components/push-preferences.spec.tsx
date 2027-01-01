// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PushPreferencesPanel } from './push-preferences';
import { detectPushTimezone } from '@/lib/push-timezone';
import type { PushPreferences } from '@/lib/use-push-preferences';

const mocks = vi.hoisted(() => ({
  getToken: vi.fn(async () => 'test-token' as string | null),
}));

vi.mock('next-intl', async () => ({
  ...(await import('@/lib/test-next-intl')).createNextIntlModuleMock(),
}));

vi.mock('@/lib/auth', () => ({
  useAuth: () => ({ getToken: mocks.getToken }),
}));

function defaults(over: Partial<PushPreferences> = {}): PushPreferences {
  return {
    // Match the detected zone so the load path does not fire its one-off
    // timezone sync PUT. Tests that want to see that PUT override this.
    timezone: detectPushTimezone(),
    quietHoursEnabled: true,
    quietStartMinute: 1320,
    quietEndMinute: 420,
    dailyCap: 6,
    mutedCategories: [],
    ...over,
  };
}

function jsonResponse(body: unknown, ok = true, status = 200): Response {
  return {
    ok,
    status,
    text: async () => JSON.stringify(body),
  } as unknown as Response;
}

interface RecordedCall {
  url: string;
  method: string;
  body: unknown;
  headers: Record<string, string>;
}

function setupFetch(options: {
  get?: () => Response | Promise<Response>;
  put?: (body: unknown) => Response | Promise<Response>;
}) {
  const calls: RecordedCall[] = [];
  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const method = (init.method ?? 'GET').toUpperCase();
      const url = String(input);
      const body = init.body ? JSON.parse(String(init.body)) : null;
      const headers = (init.headers ?? {}) as Record<string, string>;
      calls.push({ url, method, body, headers });
      if (method === 'PUT') {
        return options.put
          ? options.put(body)
          : jsonResponse({ ...defaults(), ...(body as object) });
      }
      return options.get ? options.get() : jsonResponse(defaults());
    },
  );
  vi.stubGlobal('fetch', fetchMock);
  return { calls, fetchMock };
}

beforeEach(() => {
  mocks.getToken.mockResolvedValue('test-token');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function quietSwitch() {
  return screen.getByRole('switch', { name: 'Quiet hours' });
}

async function waitForLoaded() {
  await screen.findByRole('button', { name: 'Save push preferences' });
  expect(screen.getByLabelText('Quiet from')).toHaveValue('22:00');
  expect(screen.getByLabelText('Quiet until')).toHaveValue('07:00');
}

describe('PushPreferencesPanel', () => {
  it('loads preferences and renders the switches, times, timezone and notes', async () => {
    const { calls } = setupFetch({});
    render(<PushPreferencesPanel />);

    expect(screen.getByText('Loading push preferences…')).toBeInTheDocument();
    await waitForLoaded();

    expect(calls[0].url).toMatch(/\/push\/preferences$/);
    expect(calls[0].method).toBe('GET');
    expect(calls[0].headers.Authorization).toBe('Bearer test-token');

    expect(quietSwitch()).toHaveAttribute('aria-checked', 'true');
    for (const name of [
      'Push notifications for buying',
      'Push notifications for selling',
      'Push notifications for account updates',
    ]) {
      expect(screen.getByRole('switch', { name })).toHaveAttribute(
        'aria-checked',
        'true',
      );
    }
    expect(screen.getByText(detectPushTimezone())).toBeInTheDocument();
    expect(
      screen.getByText(
        'In-app notifications always arrive. These category switches only control push.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Quiet hours queue pushes for one morning summary. Non-urgent pushes are limited to 6 per day.',
      ),
    ).toBeInTheDocument();

    // Nothing has been edited, so there is no PUT and the Save button is off.
    expect(screen.getByRole('button', { name: 'Save push preferences' })).toBeDisabled();
    expect(calls.filter((call) => call.method === 'PUT')).toHaveLength(0);
  });

  it('saves toggles in a single PUT with the detected timezone and inverse-muted categories', async () => {
    const { calls } = setupFetch({});
    render(<PushPreferencesPanel />);
    await waitForLoaded();

    fireEvent.click(quietSwitch());
    fireEvent.click(
      screen.getByRole('switch', { name: 'Push notifications for buying' }),
    );

    expect(quietSwitch()).toHaveAttribute('aria-checked', 'false');
    expect(
      screen.getByRole('switch', { name: 'Push notifications for buying' }),
    ).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();

    const save = screen.getByRole('button', { name: 'Save push preferences' });
    expect(save).toBeEnabled();
    fireEvent.click(save);

    await screen.findByText('Saved ✓');
    const puts = calls.filter((call) => call.method === 'PUT');
    expect(puts).toHaveLength(1);
    expect(puts[0].url).toMatch(/\/push\/preferences$/);
    expect(puts[0].headers.Authorization).toBe('Bearer test-token');
    expect(puts[0].headers['Content-Type']).toBe('application/json');
    expect(puts[0].body).toEqual({
      timezone: detectPushTimezone(),
      quietHoursEnabled: false,
      quietStartMinute: 1320,
      quietEndMinute: 420,
      dailyCap: 6,
      mutedCategories: ['BUYER'],
    });
    // The saved response is now the baseline: no unsaved marker, Save disabled.
    expect(screen.queryByText('Unsaved changes')).toBeNull();
    expect(screen.getByRole('button', { name: 'Save push preferences' })).toBeDisabled();
  });

  it('maps categories inversely: a muted category reads as an off switch and un-muting drops it from the PUT', async () => {
    const { calls } = setupFetch({
      get: () => jsonResponse(defaults({ mutedCategories: ['SELLER'] })),
    });
    render(<PushPreferencesPanel />);
    await waitForLoaded();

    const buying = screen.getByRole('switch', {
      name: 'Push notifications for buying',
    });
    const selling = screen.getByRole('switch', {
      name: 'Push notifications for selling',
    });
    const account = screen.getByRole('switch', {
      name: 'Push notifications for account updates',
    });
    expect(buying).toHaveAttribute('aria-checked', 'true');
    expect(selling).toHaveAttribute('aria-checked', 'false');
    expect(account).toHaveAttribute('aria-checked', 'true');

    // Turn Selling ON (un-mute SELLER) and Account OFF (mute ACCOUNT).
    fireEvent.click(selling);
    fireEvent.click(account);
    expect(selling).toHaveAttribute('aria-checked', 'true');
    expect(account).toHaveAttribute('aria-checked', 'false');

    fireEvent.click(screen.getByRole('button', { name: 'Save push preferences' }));
    await screen.findByText('Saved ✓');
    const put = calls.find((call) => call.method === 'PUT');
    expect(put?.body).toMatchObject({ mutedCategories: ['ACCOUNT'] });
  });

  it('converts time inputs to minutes and allows start == end as no quiet window', async () => {
    const { calls } = setupFetch({});
    render(<PushPreferencesPanel />);
    await waitForLoaded();

    fireEvent.change(screen.getByLabelText('Quiet from'), {
      target: { value: '23:30' },
    });
    fireEvent.change(screen.getByLabelText('Quiet until'), {
      target: { value: '06:15' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save push preferences' }));
    await screen.findByText('Saved ✓');
    expect(calls.find((call) => call.method === 'PUT')?.body).toMatchObject({
      quietStartMinute: 1410,
      quietEndMinute: 375,
    });

    // Same start and end: allowed to save, explicitly described as no window.
    fireEvent.change(screen.getByLabelText('Quiet until'), {
      target: { value: '23:30' },
    });
    expect(
      screen.getByText(
        'Start and end are the same, so there is no quiet window.',
      ),
    ).toBeInTheDocument();
    const save = screen.getByRole('button', { name: 'Save push preferences' });
    expect(save).toBeEnabled();
    fireEvent.click(save);
    await waitFor(() => {
      const puts = calls.filter((call) => call.method === 'PUT');
      expect(puts).toHaveLength(2);
      expect(puts[1].body).toMatchObject({
        quietStartMinute: 1410,
        quietEndMinute: 1410,
      });
    });
  });

  it('blocks saving and explains when a time field is cleared', async () => {
    setupFetch({});
    render(<PushPreferencesPanel />);
    await waitForLoaded();

    fireEvent.change(screen.getByLabelText('Quiet from'), {
      target: { value: '' },
    });

    expect(
      screen.getByText('Enter a valid start and end time for quiet hours.'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Save push preferences' }),
    ).toBeDisabled();
  });

  it('shows the load error with retry, and a successful retry replaces it with the form', async () => {
    let fail = true;
    const { calls } = setupFetch({
      get: () =>
        fail
          ? jsonResponse({ message: 'Preferences temporarily unavailable' }, false, 500)
          : jsonResponse(defaults()),
    });
    render(<PushPreferencesPanel />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Could not load your push preferences.');
    expect(alert).toHaveTextContent('Preferences temporarily unavailable');
    expect(screen.queryByLabelText('Quiet from')).toBeNull();

    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitForLoaded();
    await waitFor(() => expect(calls.length).toBeGreaterThanOrEqual(2));
    expect(screen.queryByText('Could not load your push preferences.')).toBeNull();
  });

  it('shows a save error and keeps the edited form so the member can retry', async () => {
    setupFetch({
      put: () => jsonResponse({ message: 'Quiet hours rejected' }, false, 400),
    });
    render(<PushPreferencesPanel />);
    await waitForLoaded();

    fireEvent.click(quietSwitch());
    fireEvent.click(screen.getByRole('button', { name: 'Save push preferences' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Could not save push preferences.');
    expect(alert).toHaveTextContent('Quiet hours rejected');
    expect(screen.queryByText('Saved ✓')).toBeNull();
    expect(quietSwitch()).toHaveAttribute('aria-checked', 'false');
    expect(
      screen.getByRole('button', { name: 'Save push preferences' }),
    ).toBeEnabled();
  });

  it('syncs a stale stored timezone to the device zone on load', async () => {
    const detected = detectPushTimezone();
    const stored = detected === 'Africa/Johannesburg' ? 'Europe/London' : 'Africa/Johannesburg';
    const { calls } = setupFetch({
      get: () => jsonResponse(defaults({ timezone: stored })),
      put: (body) =>
        jsonResponse({ ...defaults(), ...(body as object), timezone: detected }),
    });
    render(<PushPreferencesPanel />);
    await waitForLoaded();

    await waitFor(() => {
      const put = calls.find((call) => call.method === 'PUT');
      expect(put?.body).toEqual({ timezone: detected });
    });
    expect(screen.getByText(detected)).toBeInTheDocument();
  });
});
