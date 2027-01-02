import { UnauthorizedException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthController } from './auth.controller';
import {
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  SESSION_HINT_COOKIE,
} from './extract-token';

// The cookie contract around POST /auth/refresh. In particular:
//   * every successful issue also sets the path-/ session hint the frontend
//     middleware needs once the 15-minute access cookie has expired;
//   * a grace-window replay (refreshToken: null) must NOT re-set ao_rt;
//   * only an explicit 401 wipes cookies — a transient 5xx must not sign the
//     member out for good.
describe('AuthController — refresh cookie contract', () => {
  const accessExpiresAt = new Date(Date.now() + 15 * 60 * 1000);
  const refreshExpiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

  let auth: { refresh: jest.Mock };
  let res: { cookie: jest.Mock; clearCookie: jest.Mock };
  let req: Request;
  let controller: AuthController;

  beforeEach(() => {
    auth = { refresh: jest.fn() };
    res = { cookie: jest.fn(), clearCookie: jest.fn() };
    req = {
      cookies: { [REFRESH_COOKIE]: 'presented-token' },
      headers: { 'user-agent': 'jest' },
      ip: '127.0.0.1',
    } as unknown as Request;
    controller = new AuthController(auth as never, {} as never);
  });

  function cookieCall(name: string) {
    return res.cookie.mock.calls.find(([cookieName]) => cookieName === name);
  }

  it('sets access, refresh and the path-/ session hint on a normal refresh', async () => {
    auth.refresh.mockResolvedValue({
      accessToken: 'access-1',
      refreshToken: 'refresh-1',
      sessionId: 'session_1',
      accessExpiresAt,
      refreshExpiresAt,
    });

    const body = await controller.refresh(
      {} as never,
      req,
      res as unknown as Response,
    );

    expect(auth.refresh).toHaveBeenCalledWith(
      'presented-token',
      expect.objectContaining({ userAgent: 'jest', ip: '127.0.0.1' }),
    );
    expect(cookieCall(ACCESS_COOKIE)?.[2]).toEqual(
      expect.objectContaining({ path: '/', httpOnly: true, sameSite: 'lax' }),
    );
    expect(cookieCall(REFRESH_COOKIE)?.[2]).toEqual(
      expect.objectContaining({ path: '/api/auth', httpOnly: true }),
    );
    // The hint is path-/ so it is actually attached to page and RSC requests.
    expect(cookieCall(SESSION_HINT_COOKIE)).toEqual([
      'ao_s',
      '1',
      expect.objectContaining({ path: '/', httpOnly: true, sameSite: 'lax' }),
    ]);
    expect(cookieCall(SESSION_HINT_COOKIE)?.[2].expires).toEqual(
      refreshExpiresAt,
    );
    expect(body).toEqual({
      accessToken: 'access-1',
      refreshToken: 'refresh-1',
      expiresAt: accessExpiresAt.toISOString(),
    });
    expect(res.clearCookie).not.toHaveBeenCalled();
  });

  it('does not re-issue the stale refresh cookie or body token on a grace replay', async () => {
    auth.refresh.mockResolvedValue({
      accessToken: 'access-2',
      refreshToken: null,
      sessionId: 'session_1',
      accessExpiresAt,
      refreshExpiresAt,
    });

    const body = await controller.refresh(
      {} as never,
      req,
      res as unknown as Response,
    );

    expect(cookieCall(ACCESS_COOKIE)).toBeTruthy();
    expect(cookieCall(SESSION_HINT_COOKIE)).toBeTruthy();
    // The winning concurrent refresh already set the current ao_rt cookie.
    expect(cookieCall(REFRESH_COOKIE)).toBeUndefined();
    expect(body).toEqual({
      accessToken: 'access-2',
      expiresAt: accessExpiresAt.toISOString(),
    });
    expect(body).not.toHaveProperty('refreshToken');
    expect(res.clearCookie).not.toHaveBeenCalled();
  });

  it('clears all three cookies when the refresh is refused', async () => {
    auth.refresh.mockRejectedValue(new UnauthorizedException());

    await expect(
      controller.refresh({} as never, req, res as unknown as Response),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    expect(res.clearCookie).toHaveBeenCalledWith(
      ACCESS_COOKIE,
      expect.objectContaining({ path: '/' }),
    );
    expect(res.clearCookie).toHaveBeenCalledWith(
      REFRESH_COOKIE,
      expect.objectContaining({ path: '/api/auth' }),
    );
    expect(res.clearCookie).toHaveBeenCalledWith(
      SESSION_HINT_COOKIE,
      expect.objectContaining({ path: '/' }),
    );
  });

  it('keeps the cookies when refresh fails for a non-auth reason', async () => {
    auth.refresh.mockRejectedValue(new Error('database connection lost'));

    await expect(
      controller.refresh({} as never, req, res as unknown as Response),
    ).rejects.toThrow('database connection lost');

    // A deploy-time 5xx / database blip must not permanently sign the member
    // out by wiping a perfectly good refresh cookie.
    expect(res.clearCookie).not.toHaveBeenCalled();
  });
});
