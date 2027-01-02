// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { AuthProvider, useUser } from '@/lib/auth';

const ME = {
  id: 'user_1',
  email: 'tester@example.com',
  emailVerifiedAt: null,
  username: 'tester',
  firstName: null,
  lastName: null,
  avatarUrl: null,
  phone: null,
  phoneVerified: false,
  kycStatus: 'NONE',
  profileCompletedAt: null,
  sellerTier: 'STANDARD',
  createdAt: '2026-12-01T00:00:00.000Z',
  startSurface: null,
  preferredLocale: null,
};

function Probe() {
  const { user, isLoaded } = useUser();
  return (
    <span data-testid="state">
      {!isLoaded ? 'loading' : user ? `in:${user.username}` : 'out'}
    </span>
  );
}

function reply(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

// A deploy-time 5xx or dropped connection during the boot refresh used to flip
// the whole UI to signed-out even though the refresh cookie was intact. The
// client now backs off briefly and retries only transient failures.
describe('AuthProvider boot refresh resilience', () => {
  it('retries a transient 503 and keeps the member signed in', async () => {
    let refreshCalls = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/auth/refresh')) {
        refreshCalls += 1;
        if (refreshCalls < 3) return reply(503, {});
        return reply(200, {
          accessToken: 'access-1',
          expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
        });
      }
      if (url.endsWith('/auth/me')) return reply(200, ME);
      return reply(404, {});
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );

    await waitFor(
      () => expect(screen.getByTestId('state').textContent).toBe('in:tester'),
      { timeout: 5000 },
    );
    expect(refreshCalls).toBe(3);
  });

  it('does not retry an explicit 401 refusal', async () => {
    const fetchMock = vi.fn(async () => reply(401, {}));
    vi.stubGlobal('fetch', fetchMock);

    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId('state').textContent).toBe('out'),
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
