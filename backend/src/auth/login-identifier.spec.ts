import * as bcrypt from 'bcryptjs';
import { UnauthorizedException } from '@nestjs/common';
import { AuthService } from './auth.service';
import { SmsService } from '../sms/sms.service';

const PASSWORD = 'Secret123!';
const PHONE = '+27821234567';
const hash = bcrypt.hashSync(PASSWORD, 4);

function candidate(over: Record<string, unknown> = {}) {
  return {
    id: 'u1',
    email: 'seller@example.com',
    usernameLower: 'seller',
    passwordHash: hash,
    emailVerifiedAt: new Date(),
    failedLoginCount: 0,
    lockedUntil: null,
    isBanned: false,
    accountClosedAt: null,
    ...over,
  };
}

function build(candidates: ReturnType<typeof candidate>[]) {
  const prisma = {
    user: {
      findMany: jest.fn().mockResolvedValue(candidates),
      update: jest.fn().mockResolvedValue({}),
    },
    loginEvent: { create: jest.fn().mockResolvedValue({}) },
  };
  const sessions = {
    create: jest
      .fn()
      .mockResolvedValue({ sessionId: 's1', accessToken: 'a', refreshToken: 'r' }),
  };
  const sms = new SmsService({} as never);
  const service = new AuthService(
    prisma as never,
    sessions as never,
    {} as never,
    {} as never,
    sms,
  );
  return { service, prisma, sessions };
}

describe('login identifier — email, username or phone', () => {
  it('finds a member by a locally formatted cell number', async () => {
    const { service, prisma, sessions } = build([candidate()]);

    await expect(
      service.login({ identifier: '082 123 4567', password: PASSWORD }, {}),
    ).resolves.toMatchObject({ userId: 'u1' });
    expect(sessions.create).toHaveBeenCalledWith('u1', {});
    expect(prisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          OR: [
            { email: '082 123 4567' },
            { usernameLower: '082 123 4567' },
            { phone: { in: [PHONE, '082 123 4567'] } },
          ],
        },
      }),
    );
  });

  it('still finds a member by username, case-insensitively', async () => {
    const { service } = build([candidate()]);

    await expect(
      service.login({ identifier: 'Seller', password: PASSWORD }, {}),
    ).resolves.toMatchObject({ userId: 'u1' });
  });

  it('matches the right password when a phone number is shared by two accounts', async () => {
    const other = candidate({
      id: 'u2',
      email: 'other@example.com',
      usernameLower: 'other',
      passwordHash: bcrypt.hashSync('Different123!', 4),
    });
    const mine = candidate({ id: 'u3', email: 'mine@example.com', usernameLower: 'mine' });
    const { service } = build([other, mine]);

    await expect(
      service.login({ identifier: '0821234567', password: PASSWORD }, {}),
    ).resolves.toMatchObject({ userId: 'u3' });
  });

  it('refuses an unknown identifier with the same generic message', async () => {
    const { service } = build([]);

    await expect(
      service.login({ identifier: 'nobody@example.com', password: PASSWORD }, {}),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
