// @vitest-environment jsdom
//
// Phase 1 PWA nav: the unresolved-alert count is one shared provider, not a
// per-surface poll. BottomTabBar (browser tabs) and the PWA menu both read the
// same context; with two consumers there must still be ONE fetch per poll,
// both consumers must see the same number, and the app-icon badge must mirror
// it. Signed-out = 0 with no request.

import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { useAlertsBadge, AlertsBadgeProvider } from './alerts-badge';

const auth = vi.hoisted(() => ({ signedIn: true }));

vi.mock('@/lib/auth', () => ({
  useUser: () => ({ isSignedIn: auth.signedIn }),
  useAuth: () => ({ getToken: async () => 'test-token' }),
}));

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
}));

function Probe({ name }: { name: string }) {
  const count = useAlertsBadge();
  return <span data-testid={name}>{count}</span>;
}

function Tree({ children }: { children?: ReactNode }) {
  return (
    <AlertsBadgeProvider>
      <Probe name="a" />
      <Probe name="b" />
      {children}
    </AlertsBadgeProvider>
  );
}

describe('AlertsBadgeProvider', () => {
  const fetchMock = vi.fn();
  const setAppBadge = vi.fn(async () => {});
  const clearAppBadge = vi.fn(async () => {});

  beforeEach(() => {
    auth.signedIn = true;
    fetchMock.mockReset();
    setAppBadge.mockClear();
    clearAppBadge.mockClear();
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ total: 3 }),
    });
    vi.stubGlobal('fetch', fetchMock);
    // jsdom has no Badging API — install spies so the mirror is observable.
    Object.defineProperty(navigator, 'setAppBadge', {
      configurable: true,
      value: setAppBadge,
    });
    Object.defineProperty(navigator, 'clearAppBadge', {
      configurable: true,
      value: clearAppBadge,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('polls once for two consumers, shares the count and mirrors the app badge', async () => {
    render(<Tree />);
    await waitFor(() => expect(screen.getByTestId('a').textContent).toBe('3'));
    expect(screen.getByTestId('b').textContent).toBe('3');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toContain(
      '/notifications/me/active-count',
    );
    expect(setAppBadge).toHaveBeenCalledWith(3);
  });

  it('clears the app badge when the count drops to zero', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ total: 0 }) });
    render(<Tree />);
    await waitFor(() => expect(clearAppBadge).toHaveBeenCalled());
    expect(screen.getByTestId('a').textContent).toBe('0');
    expect(setAppBadge).not.toHaveBeenCalled();
  });

  it('re-polls on gg:alerts-changed so a dismissal drops the badge immediately', async () => {
    render(<Tree />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ total: 1 }) });
    await act(async () => {
      window.dispatchEvent(new Event('gg:alerts-changed'));
    });
    await waitFor(() => expect(screen.getByTestId('a').textContent).toBe('1'));
    expect(screen.getByTestId('b').textContent).toBe('1');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(setAppBadge).toHaveBeenLastCalledWith(1);
  });

  it('shows 0 and makes no request when signed out', async () => {
    auth.signedIn = false;
    render(<Tree />);
    await waitFor(() => expect(screen.getByTestId('a').textContent).toBe('0'));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps the last known count when the request fails', async () => {
    fetchMock.mockRejectedValue(new Error('network down'));
    render(<Tree />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId('a').textContent).toBe('0');
  });
});
