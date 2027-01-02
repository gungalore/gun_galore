import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash } from 'crypto';
import { SessionService } from './session.service';

// Refresh-token rotation is what keeps a signed-in phone signed in. These tests
// pin the two halves that previously fought each other:
//   * a normal refresh rotates once and hands back the NEW token;
//   * a grace-window replay (a concurrent refresh that lost the race) must NEVER
//     hand the caller the old token to store again — it stops working when the
//     30-second window closes, so re-cookieing it with a fresh 30-day expiry
//     guaranteed a sign-out on the next refresh.
describe('SessionService — refresh token rotation', () => {
  const SECRET = 'rotate-spec-secret-0123456789abcdef';
  const originalEnv = process.env;
  const sha = (token: string) =>
    createHash('sha256').update(token).digest('hex');

  let prisma: {
    session: {
      findUnique: jest.Mock;
      findFirst: jest.Mock;
      updateMany: jest.Mock;
    };
  };
  let service: SessionService;

  beforeEach(() => {
    process.env = { ...originalEnv, JWT_MEMBER_SECRET: SECRET };
    prisma = {
      session: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        updateMany: jest.fn(),
      },
    };
    service = new SessionService(prisma as never, new JwtService({}));
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('rotates a live session and returns the new refresh token', async () => {
    const presented = 'old-refresh-token';
    const live = {
      id: 'session_1',
      userId: 'user_1',
      revokedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
    };
    prisma.session.findUnique.mockResolvedValue(live);
    prisma.session.updateMany.mockResolvedValue({ count: 1 });

    const issued = await service.rotate(presented, {
      userAgent: 'jest',
      ip: '127.0.0.1',
    });

    expect(issued.refreshToken).toEqual(expect.any(String));
    expect(issued.refreshToken).not.toBe(presented);
    expect(issued.refreshToken).toHaveLength(43);
    expect(issued.sessionId).toBe('session_1');

    const payload = new JwtService({}).decode<{
      sub?: string;
      sid?: string;
    }>(issued.accessToken);
    expect(payload?.sub).toBe('user_1');
    expect(payload?.sid).toBe('session_1');

    expect(prisma.session.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'session_1',
          refreshHash: sha(presented),
          revokedAt: null,
        },
      }),
    );
    const data = prisma.session.updateMany.mock.calls[0][0].data;
    expect(data.refreshHash).toBe(sha(issued.refreshToken as string));
    expect(data.prevRefreshHash).toBe(sha(presented));
    expect(data.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  it('answers a grace-window replay with an access token only, never the stale refresh token', async () => {
    const presented = 'rotated-away-token';
    const recentExpiry = new Date(Date.now() + 20 * 24 * 60 * 60 * 1000);
    prisma.session.findUnique.mockResolvedValue(null);
    prisma.session.findFirst.mockResolvedValue({
      id: 'session_1',
      userId: 'user_1',
      refreshHash: sha('the-current-token'),
      expiresAt: recentExpiry,
    });

    const issued = await service.rotate(presented, {});

    expect(issued.refreshToken).toBeNull();
    expect(issued.refreshExpiresAt).toBe(recentExpiry);
    expect(issued.accessToken).toBeTruthy();
    // ⚠️ The old code returned `presented` here. A browser that re-stored it
    // via Set-Cookie was logged out as soon as prevRefreshExpiresAt passed.
    expect(issued.refreshToken).not.toBe(presented);
    // The winning refresh already rotated the row; a second update would
    // invalidate the token that request is holding.
    expect(prisma.session.updateMany).not.toHaveBeenCalled();

    const lookup = prisma.session.findFirst.mock.calls[0][0];
    expect(lookup.where.prevRefreshHash).toBe(sha(presented));
    expect(lookup.where.prevRefreshExpiresAt.gt).toBeInstanceOf(Date);
    expect(lookup.where.revokedAt).toBeNull();
  });

  it('rejects a token that matches neither the current nor the recent hash', async () => {
    prisma.session.findUnique.mockResolvedValue(null);
    prisma.session.findFirst.mockResolvedValue(null);

    await expect(service.rotate('forged-token', {})).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(prisma.session.updateMany).not.toHaveBeenCalled();
  });

  it('revokes a session presented after it was closed', async () => {
    prisma.session.findUnique.mockResolvedValue({
      id: 'session_1',
      userId: 'user_1',
      revokedAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
    });
    prisma.session.updateMany.mockResolvedValue({ count: 1 });

    await expect(service.rotate('closed-token', {})).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(prisma.session.updateMany).toHaveBeenCalledWith({
      where: { id: 'session_1', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });
});
