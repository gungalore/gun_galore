import { NotificationsService } from './notifications.service';
import {
  listingShareMessage,
  welcomeShareMessage,
  whatsappShareUrl,
} from './onboarding-email';

function makeService(overrides: Record<string, unknown> = {}) {
  const svc = Object.create(NotificationsService.prototype) as NotificationsService;
  Object.assign(svc as unknown as Record<string, unknown>, {
    logger: { log: jest.fn(), debug: jest.fn(), warn: jest.fn(), error: jest.fn() },
    appUrl: 'https://alloutdoor.co.za',
    send: jest.fn().mockResolvedValue(undefined),
    persistByEmail: jest.fn().mockResolvedValue(undefined),
    ...overrides,
  });
  return svc;
}

const verifiedUser = {
  id: 'u1',
  email: 'buyer@example.com',
  username: 'tester',
  firstName: 'San',
  emailVerifiedAt: new Date(),
  accountClosedAt: null,
  isBanned: false,
  notifyEmailEnabled: true,
  welcomeEmailSentAt: null,
};

describe('onboarding share links', () => {
  it('encodes a welcome message carrying the canonical site URL', () => {
    const msg = welcomeShareMessage('https://alloutdoor.co.za');
    expect(msg).toContain('https://alloutdoor.co.za');
    const link = whatsappShareUrl(msg);
    expect(link.startsWith('https://wa.me/?text=')).toBe(true);
    expect(decodeURIComponent(link.slice('https://wa.me/?text='.length))).toBe(msg);
  });

  it('encodes listing titles and their public link without raw HTML', () => {
    const msg = listingShareMessage('Tent & stove <set>', 'https://alloutdoor.co.za/listings/L1');
    const link = whatsappShareUrl(msg);
    expect(link).not.toContain('<');
    expect(decodeURIComponent(link.slice('https://wa.me/?text='.length))).toBe(msg);
    expect(msg).toContain('https://alloutdoor.co.za/listings/L1');
  });
});

describe('welcomeNewMember', () => {
  it('sends once with the logo and WhatsApp share link to a verified member', async () => {
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue(verifiedUser),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const svc = makeService({ prisma });
    await expect(svc.welcomeNewMember('u1')).resolves.toBe(true);

    expect(prisma.user.updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({
        id: 'u1',
        welcomeEmailSentAt: null,
        notifyEmailEnabled: true,
        emailVerifiedAt: { not: null },
      }),
      data: { welcomeEmailSentAt: expect.any(Date) },
    });
    const send = (svc as unknown as { send: jest.Mock }).send;
    expect(send).toHaveBeenCalledTimes(1);
    const [to, subject, html] = send.mock.calls[0] as [string, string, string];
    expect(to).toBe('buyer@example.com');
    expect(subject).toMatch(/Welcome to ALL Outdoor/);
    expect(html).toContain('/brand/email-logo-light.png?v=20261223');
    expect(html).toContain('https://wa.me/?text=');
    expect(html).toContain('https://alloutdoor.co.za');
    expect(html).toContain('>San</strong>');
  });

  it('does not send to an unverified address or consume its claim', async () => {
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({ ...verifiedUser, emailVerifiedAt: null }),
        updateMany: jest.fn(),
      },
    };
    const svc = makeService({ prisma });
    await expect(svc.welcomeNewMember('u1')).resolves.toBe(false);
    expect(prisma.user.updateMany).not.toHaveBeenCalled();
    expect((svc as unknown as { send: jest.Mock }).send).not.toHaveBeenCalled();
  });

  it('does not send when another request already claimed the one-time email', async () => {
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue(verifiedUser),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
    };
    const svc = makeService({ prisma });
    await expect(svc.welcomeNewMember('u1')).resolves.toBe(false);
    expect((svc as unknown as { send: jest.Mock }).send).not.toHaveBeenCalled();
  });
});

describe('firstListingLive', () => {
  const seller = {
    id: 'u1',
    email: 'seller@example.com',
    firstName: 'Sam',
    username: 'seller',
    notifyEmailEnabled: true,
    accountClosedAt: null,
    isBanned: false,
    welcomeEmailSentAt: new Date(),
    firstListingLiveEmailSentAt: null,
  };
  const liveListing = {
    id: 'L1',
    title: 'Tent & <stove>',
    status: 'ACTIVE',
    seller,
    images: [{ id: 'im1' }],
  };

  it('sends once for ACTIVE with a primary photo and includes the branded listing share link', async () => {
    const prisma = {
      listing: { findUnique: jest.fn().mockResolvedValue(liveListing) },
      user: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    const svc = makeService({ prisma });
    await svc.firstListingLive('L1');
    const send = (svc as unknown as { send: jest.Mock }).send;
    expect(send).toHaveBeenCalledTimes(1);
    const [to, subject, html] = send.mock.calls[0] as [string, string, string];
    expect(to).toBe('seller@example.com');
    expect(subject).toBe('Your first listing is live on ALL Outdoor');
    expect(html).toContain('/brand/email-logo-light.png?v=20261223');
    expect(html).toContain('https://alloutdoor.co.za/listings/L1');
    expect(html).toContain('https://wa.me/?text=');
    expect(html).toContain('Tent &amp; &lt;stove&gt;');
    expect((svc as unknown as { persistByEmail: jest.Mock }).persistByEmail).toHaveBeenCalled();
  });

  it.each([
    ['coverless ACTIVE', { ...liveListing, images: [] }],
    ['pending with cover', { ...liveListing, status: 'PENDING_REVIEW' }],
  ])('waits for a ready listing: %s', async (_label, listing) => {
    const prisma = {
      listing: { findUnique: jest.fn().mockResolvedValue(listing) },
      user: { updateMany: jest.fn() },
    };
    const svc = makeService({ prisma });
    await svc.firstListingLive('L1');
    expect(prisma.user.updateMany).not.toHaveBeenCalled();
    expect((svc as unknown as { send: jest.Mock }).send).not.toHaveBeenCalled();
  });

  it('does not send a first-listing email to an existing seller who already had one live', async () => {
    const prisma = {
      listing: {
        findUnique: jest.fn().mockResolvedValue({
          ...liveListing,
          seller: { ...seller, firstListingLiveEmailSentAt: new Date() },
        }),
      },
      user: { updateMany: jest.fn() },
    };
    const svc = makeService({ prisma });
    await svc.firstListingLive('L1');
    expect(prisma.user.updateMany).not.toHaveBeenCalled();
    expect((svc as unknown as { send: jest.Mock }).send).not.toHaveBeenCalled();
  });

  it('does not claim or send when email notifications are switched off', async () => {
    const prisma = {
      listing: {
        findUnique: jest.fn().mockResolvedValue({
          ...liveListing,
          seller: { ...seller, notifyEmailEnabled: false },
        }),
      },
      user: { updateMany: jest.fn() },
    };
    const svc = makeService({ prisma });
    await svc.firstListingLive('L1');
    expect(prisma.user.updateMany).not.toHaveBeenCalled();
    expect((svc as unknown as { send: jest.Mock }).send).not.toHaveBeenCalled();
  });
});

describe('admin listingApproved uses the first-live email instead of a duplicate', () => {
  const d = {
    listingId: 'L1',
    listingTitle: 'Tent',
    sellerEmail: 'seller@example.com',
    sellerName: 'Sam',
  };

  it('does not also send the generic approved email for a qualifying first listing', async () => {
    const svc = makeService();
    (svc as unknown as { sendFirstListingLiveIfFirst: jest.Mock }).sendFirstListingLiveIfFirst =
      jest.fn().mockResolvedValue('sent');
    await svc.listingApproved(d);
    expect((svc as unknown as { persistByEmail: jest.Mock }).persistByEmail).not.toHaveBeenCalled();
    expect((svc as unknown as { send: jest.Mock }).send).not.toHaveBeenCalled();
  });

  it('keeps sending the generic approved email for a later listing', async () => {
    const svc = makeService();
    (svc as unknown as { sendFirstListingLiveIfFirst: jest.Mock }).sendFirstListingLiveIfFirst =
      jest.fn().mockResolvedValue('not-first');
    await svc.listingApproved(d);
    expect((svc as unknown as { persistByEmail: jest.Mock }).persistByEmail).toHaveBeenCalledTimes(1);
    expect((svc as unknown as { send: jest.Mock }).send).toHaveBeenCalledTimes(1);
  });
});

describe('existing-customer catch-up', () => {
  const users = [
    {
      id: 'u1', email: 'seller@example.com', firstName: 'Sam', username: 'seller',
      listings: [{ id: 'L1', title: 'Tent' }],
    },
    {
      id: 'u2', email: 'buyer@example.com', firstName: 'San', username: 'buyer', listings: [],
    },
  ];

  it('dry-run selects one listing variant and one welcome without claiming or sending', async () => {
    const prisma = {
      user: {
        findMany: jest.fn().mockResolvedValue(users),
        updateMany: jest.fn(),
      },
    };
    const svc = makeService({ prisma });
    await expect(svc.sendExistingCustomerCatchup()).resolves.toEqual({
      dryRun: true, scanned: 2, welcome: 1, listing: 1, skipped: 0,
    });
    expect(prisma.user.updateMany).not.toHaveBeenCalled();
    expect((svc as unknown as { send: jest.Mock }).send).not.toHaveBeenCalled();
    expect(prisma.user.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        emailVerifiedAt: { not: null },
        accountClosedAt: null,
        isBanned: false,
        notifyEmailEnabled: true,
        welcomeEmailSentAt: null,
      }),
    }));
  });

  it('apply sends the listing variant to an existing seller and welcome to a non-seller', async () => {
    const prisma = {
      user: {
        findMany: jest.fn().mockResolvedValue(users),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const svc = makeService({ prisma, resend: {} });
    const result = await svc.sendExistingCustomerCatchup({ apply: true });
    expect(result).toMatchObject({ dryRun: false, scanned: 2, welcome: 1, listing: 1 });
    const send = (svc as unknown as { send: jest.Mock }).send;
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0][1]).toBe('Your listing is live on ALL Outdoor');
    expect(String(send.mock.calls[0][2])).not.toContain('Your first listing');
    expect(send.mock.calls[1][1]).toMatch(/Welcome to ALL Outdoor/);
    // First seller gets welcome claim + defensive first-listing flag; buyer gets welcome only.
    expect(prisma.user.updateMany).toHaveBeenCalledTimes(3);
  });

  it('refuses to apply without Resend configuration instead of marking everyone sent', async () => {
    const prisma = { user: { findMany: jest.fn() } };
    const svc = makeService({ prisma, resend: null });
    await expect(svc.sendExistingCustomerCatchup({ apply: true })).rejects.toThrow(
      /RESEND_API_KEY is not set/,
    );
    expect(prisma.user.findMany).not.toHaveBeenCalled();
  });
});
