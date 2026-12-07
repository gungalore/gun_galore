// @vitest-environment jsdom

import { createElement } from 'react';
import { act, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePwaInstalled } from './use-pwa-installed';

// The hook reads three things the test must control — auth state, standalone
// mode and the authenticated API call — so each is a hoisted mock plus a
// mutable `state` the cases flip before render.
const mocks = vi.hoisted(() => ({
  state: { isLoaded: true, isSignedIn: true, standalone: false },
  getToken: vi.fn(async () => 'token' as string | null),
  apiFetch: vi.fn(async () => ({}) as unknown),
}));

vi.mock('./auth', () => ({
  useAuth: () => ({ getToken: mocks.getToken }),
  useUser: () => ({
    isLoaded: mocks.state.isLoaded,
    isSignedIn: mocks.state.isSignedIn,
  }),
}));

vi.mock('./use-standalone', () => ({
  useStandalone: () => mocks.state.standalone,
}));

vi.mock('./api', () => ({
  apiFetch: mocks.apiFetch,
}));

function Probe() {
  usePwaInstalled();
  return null;
}

/** The report runs in an async IIFE, so let one microtask turn complete. */
async function flush() {
  await act(async () => {
    await Promise.resolve();
  });
}

describe('usePwaInstalled', () => {
  beforeEach(() => {
    mocks.state.isLoaded = true;
    mocks.state.isSignedIn = true;
    mocks.state.standalone = false;
    window.sessionStorage.clear();
  });

  afterEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
  });

  it('does not report while signed out', async () => {
    mocks.state.isSignedIn = false;

    render(createElement(Probe));
    await flush();

    expect(mocks.apiFetch).not.toHaveBeenCalled();
  });

  it('reports once when signed in and running standalone', async () => {
    mocks.state.standalone = true;

    render(createElement(Probe));

    await waitFor(() => expect(mocks.apiFetch).toHaveBeenCalledTimes(1));
    expect(mocks.apiFetch).toHaveBeenCalledWith('/users/me/pwa-installed', {
      method: 'POST',
      headers: { Authorization: 'Bearer token' },
    });
  });

  it('does not report twice in the same browser session', async () => {
    mocks.state.standalone = true;

    const first = render(createElement(Probe));
    await waitFor(() => expect(mocks.apiFetch).toHaveBeenCalledTimes(1));

    // A remount (soft navigation / re-render of the shell) is a new mount but
    // still the same session, so the sessionStorage guard must absorb it.
    first.unmount();
    render(createElement(Probe));
    await flush();

    expect(mocks.apiFetch).toHaveBeenCalledTimes(1);
  });

  it('reports when appinstalled fires outside standalone', async () => {
    render(createElement(Probe));
    await flush();
    expect(mocks.apiFetch).not.toHaveBeenCalled();

    act(() => {
      window.dispatchEvent(new Event('appinstalled'));
    });
    await waitFor(() => expect(mocks.apiFetch).toHaveBeenCalledTimes(1));

    // A second event in the same session is skipped by the same guard.
    act(() => {
      window.dispatchEvent(new Event('appinstalled'));
    });
    await flush();

    expect(mocks.apiFetch).toHaveBeenCalledTimes(1);
  });
});
