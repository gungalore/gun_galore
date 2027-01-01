import { BadRequestException, NotFoundException } from '@nestjs/common';
import { UsersService } from './users.service';

// Address-book CRUD + notification-preference logic (Phase 2). Light Prisma
// mock; $transaction runs the callback against the same mock.
describe('UsersService — address book & notification prefs', () => {
  let prisma: {
    user: {
      findUnique: jest.Mock;
      update: jest.Mock;
      updateMany: jest.Mock;
    };
    address: {
      findMany: jest.Mock;
      findFirst: jest.Mock;
      count: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
      updateMany: jest.Mock;
      delete: jest.Mock;
    };
    notificationConsent: {
      createMany: jest.Mock;
    };
    $transaction: jest.Mock;
  };
  let service: UsersService;

  const validAddr = {
    street: '1 Main Rd',
    city: 'Cape Town',
    postalCode: '8001',
    province: 'WESTERN_CAPE',
  };

  beforeEach(() => {
    prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({ id: 'u1' }),
        update: jest.fn().mockResolvedValue({}),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      address: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn(),
        count: jest.fn().mockResolvedValue(0),
        create: jest.fn().mockImplementation(({ data }) => ({ id: 'a1', ...data })),
        update: jest.fn().mockImplementation(({ data }) => ({ id: 'a1', ...data })),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        delete: jest.fn().mockResolvedValue({}),
      },
      notificationConsent: {
        createMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      $transaction: jest.fn(async (cb) => cb(prisma)),
    };
    service = new UsersService(
      prisma as never,
      {} as never,
      { resolveByEntity: jest.fn(), resolveBankDetailTasks: jest.fn() } as never,
      { purgeForUser: jest.fn() } as never,
      // Account deletion removes a member's encrypted licence documents before
      // the cascade takes the rows that point at them.
      { purgeForUser: jest.fn(async () => ({ filesRemoved: 0, filesFailed: 0, motivations: 0 })) } as never,
      // And the pair that matters most: the identity document and the selfie
      // are encrypted files on disk, and a Prisma cascade cannot reach the
      // filesystem.
      { purgeKycFiles: jest.fn(async () => ({ removed: 0, failed: 0 })) } as never,
      // Closing an account without erasing the evidence.
      {
        close: jest.fn(async () => ({ userId: 'c', cancelledListingIds: [] })),
        canClose: jest.fn(async () => ({ canClose: true, restricted: false, blockers: [] })),
        assertReason: jest.fn((r: string) => r),
      } as never,
      // SessionService — closing an account revokes every live session.
      { revokeAllForUser: jest.fn(async () => 0) } as never,
      // CloudinaryService — profile photos.
      { uploadImage: jest.fn(async () => ({ url: 'https://cdn/x.jpg', publicId: 'x' })) } as never,
    );
  });

  it('makes the first saved address the default', async () => {
    prisma.address.count.mockResolvedValue(0);
    const created = await service.createAddress('clerk1', validAddr as never);
    expect(created.isDefault).toBe(true);
  });

  it('clears the previous default when a new default is added', async () => {
    prisma.address.count.mockResolvedValue(2);
    await service.createAddress('u1', { ...validAddr, isDefault: true } as never);
    expect(prisma.address.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'u1', isDefault: true },
        data: { isDefault: false },
      }),
    );
  });

  it('does not auto-default a non-first address', async () => {
    prisma.address.count.mockResolvedValue(3);
    const created = await service.createAddress('clerk1', validAddr as never);
    expect(created.isDefault).toBe(false);
  });

  it('rejects updating an address that is not the user’s', async () => {
    prisma.address.findFirst.mockResolvedValue(null);
    await expect(
      service.updateAddress('clerk1', 'aX', { city: 'Durban' } as never),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('promotes another address to default when the default is deleted', async () => {
    prisma.address.findFirst
      .mockResolvedValueOnce({ id: 'a1', userId: 'u1', isDefault: true }) // the one being deleted
      .mockResolvedValueOnce({ id: 'a2', userId: 'u1', isDefault: false }); // next to promote
    await service.deleteAddress('clerk1', 'a1');
    expect(prisma.address.delete).toHaveBeenCalledWith({ where: { id: 'a1' } });
    expect(prisma.address.update).toHaveBeenCalledWith({
      where: { id: 'a2' },
      data: { isDefault: true },
    });
  });

  // ── The profile address joins the book ──────────────────────────────
  const profileColumns = {
    addrBuilding: 'Unit 4',
    addrStreet: '9 Profile Rd',
    addrAddress2: null,
    addrSuburb: 'Rondebosch',
    addrCity: 'Cape Town',
    addrPostalCode: '7700',
    addrProvince: 'WESTERN_CAPE',
    addrLat: -33.9,
    addrLng: 18.4,
  };

  it('lists the complete profile address as a book entry and default', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'u1', ...profileColumns });
    prisma.address.findMany.mockResolvedValue([
      { id: 'a1', userId: 'u1', isDefault: false },
    ]);
    const rows = await service.listAddresses('u1');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      id: 'profile',
      label: 'Profile address',
      street: '9 Profile Rd',
      isDefault: true,
    });
  });

  it('does not mark the profile address default when a book address is default', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'u1', ...profileColumns });
    prisma.address.findMany.mockResolvedValue([
      { id: 'a1', userId: 'u1', isDefault: true },
    ]);
    const rows = await service.listAddresses('u1');
    expect(
      rows.find((r) => r.id === 'profile')?.isDefault,
    ).toBe(false);
  });

  it('omits an incomplete profile address from the book', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'u1',
      ...profileColumns,
      addrStreet: null,
    });
    await expect(service.listAddresses('u1')).resolves.toEqual([]);
  });

  it('does not auto-default the first book address when a profile address exists', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'u1', ...profileColumns });
    prisma.address.count.mockResolvedValue(0);
    const created = await service.createAddress('u1', validAddr as never);
    expect(created.isDefault).toBe(false);
  });

  it('making the profile address default clears the book default', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'u1', ...profileColumns });
    prisma.address.findFirst.mockResolvedValue(null);
    await service.updateAddress('u1', 'profile', { isDefault: true } as never);
    expect(prisma.address.updateMany).toHaveBeenCalledWith({
      where: { userId: 'u1', isDefault: true },
      data: { isDefault: false },
    });
  });

  it('edits the profile address through the address-book PATCH', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'u1', ...profileColumns });
    prisma.address.findFirst.mockResolvedValue(null);
    await service.updateAddress('u1', 'profile', {
      street: '11 New Rd',
      label: 'Ignored',
    } as never);
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: 'u1' },
      data: { addrStreet: '11 New Rd' },
    });
  });

  it('refuses to delete the profile address', async () => {
    await expect(
      service.deleteAddress('u1', 'profile'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  // ⚠️ THE FLOOR LIVES IN THE `where`, so these assert on updateMany, not
  // update. Turning SMS off is only allowed while email is still on, and that
  // condition rides along in the WHERE rather than being decided by an earlier
  // read — two tabs racing can no longer land on both-off.
  it('writes only the provided notification-preference booleans', async () => {
    prisma.user.updateMany.mockResolvedValue({ count: 1 });
    prisma.user.findUnique.mockResolvedValue({
      notifyEmailEnabled: true,
      notifySmsEnabled: false,
    });
    await service.updateNotificationPrefs('clerk1', { smsEnabled: false });
    expect(prisma.user.updateMany).toHaveBeenCalledWith({
      where: { id: 'clerk1', notifyEmailEnabled: true },
      data: { notifySmsEnabled: false },
    });
  });

  // ⚠️ The frontend PATCHes ONLY the toggle being flipped, so a body of
  // { smsEnabled: false } is all the server sees — the fact that email is
  // already off lives in the row. The guarded WHERE simply fails to match it.
  it('refuses to leave a member with neither email nor SMS', async () => {
    prisma.user.updateMany.mockResolvedValue({ count: 0 });
    prisma.user.findUnique.mockResolvedValue({ id: 'u1' });
    await expect(
      service.updateNotificationPrefs('clerk1', { smsEnabled: false }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  // Both halves in one body is decidable from the body alone, so it must not
  // cost a round trip.
  it('rejects both channels off in one body without touching the row', async () => {
    await expect(
      service.updateNotificationPrefs('clerk1', {
        emailEnabled: false,
        smsEnabled: false,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.user.updateMany).not.toHaveBeenCalled();
  });

  // ── NotificationConsent (the consent audit trail) ─────────────────
  //
  // Append-only: one row per channel this call actually SET, tagged with the
  // caller's source.
  describe('NotificationConsent rows', () => {
    beforeEach(() => {
      prisma.user.updateMany.mockResolvedValue({ count: 1 });
      prisma.user.findUnique.mockResolvedValue({
        notifyEmailEnabled: true,
        notifySmsEnabled: true,
      });
    });

    it('writes one row per channel actually set, defaulting to profile_settings', async () => {
      await service.updateNotificationPrefs('clerk1', {
        emailEnabled: true,
        smsEnabled: true,
      });
      expect(prisma.notificationConsent.createMany).toHaveBeenCalledWith({
        data: [
          { userId: 'clerk1', channel: 'EMAIL', enabled: true, source: 'profile_settings' },
          { userId: 'clerk1', channel: 'SMS', enabled: true, source: 'profile_settings' },
        ],
      });
    });

    it('tags rows with the caller-supplied source', async () => {
      await service.updateNotificationPrefs(
        'clerk1',
        { smsEnabled: true },
        'signup_sheet',
      );
      expect(prisma.notificationConsent.createMany).toHaveBeenCalledWith({
        data: [{ userId: 'clerk1', channel: 'SMS', enabled: true, source: 'signup_sheet' }],
      });
    });

    it('writes no consent row when the floor rejects the patch', async () => {
      await expect(
        service.updateNotificationPrefs('clerk1', {
          emailEnabled: false,
          smsEnabled: false,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.notificationConsent.createMany).not.toHaveBeenCalled();
    });
  });

  // ── channelPrefsPromptedAt (post-sign-up sheet, "shown once") ─────
  describe('markChannelPrefsPrompted', () => {
    it('stamps the field only if it is still null', async () => {
      await service.markChannelPrefsPrompted('u1');
      expect(prisma.user.updateMany).toHaveBeenCalledWith({
        where: { id: 'u1', channelPrefsPromptedAt: null },
        data: { channelPrefsPromptedAt: expect.any(Date) },
      });
    });
  });

  describe('markPwaInstalled', () => {
    it('stamps pwaInstalledAt the first time the app reports installed', async () => {
      const at = new Date('2026-12-07T10:00:00.000Z');
      prisma.user.updateMany.mockResolvedValue({ count: 1 });
      prisma.user.findUnique.mockResolvedValue({ pwaInstalledAt: at });
      await expect(service.markPwaInstalled('u1')).resolves.toEqual({
        pwaInstalledAt: at,
      });
      expect(prisma.user.updateMany).toHaveBeenCalledWith({
        where: { id: 'u1', pwaInstalledAt: null },
        data: { pwaInstalledAt: expect.any(Date) },
      });
    });

    it('never overwrites an existing stamp (idempotent)', async () => {
      const first = new Date('2026-12-01T09:00:00.000Z');
      prisma.user.updateMany.mockResolvedValue({ count: 0 });
      prisma.user.findUnique.mockResolvedValue({ pwaInstalledAt: first });
      await expect(service.markPwaInstalled('u1')).resolves.toEqual({
        pwaInstalledAt: first,
      });
      // The CAS on `pwaInstalledAt: null` is what makes the second call a
      // no-op; the returned stamp is still the original one.
      expect(prisma.user.updateMany).toHaveBeenCalledWith({
        where: { id: 'u1', pwaInstalledAt: null },
        data: { pwaInstalledAt: expect.any(Date) },
      });
    });

    it('404s when the member no longer exists', async () => {
      prisma.user.updateMany.mockResolvedValue({ count: 0 });
      prisma.user.findUnique.mockResolvedValue(null);
      await expect(service.markPwaInstalled('gone')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });
});

// ── account deletion ────────────────────────────────────────────────
//
// Both branches of deleteById used to leak a member's encrypted licence
// documents, in opposite directions: a hard delete cascaded the rows away and
// left the files unreachable, and the PII-scrub fallback kept the User row so
// the motivations survived an erasure request entirely.

describe('UsersService.deleteById', () => {
  function build(
    opts: { firearmTxns?: number; payoutsDue?: number } = {},
  ) {
    const retention = {
      purgeForUser: jest.fn(async () => ({
        filesRemoved: 2,
        filesFailed: 0,
        motivations: 1,
      })),
    };
    const order: string[] = [];
    let scrubbed: Record<string, unknown> = {};
    let counts = 0;
    const prisma: any = {
      user: {
        findFirst: jest.fn(async () => ({ id: 'u-1' })),
        deleteMany: jest.fn(async () => {
          order.push('user.delete');
          return { count: 1 };
        }),
        updateMany: jest.fn(async (a: any) => {
          order.push('user.scrub');
          scrubbed = a.data;
          return { count: 1 };
        }),
      },
      // First count is the firearm-transfer hold, second is payouts owed.
      transaction: {
        count: jest.fn(async () => {
          counts += 1;
          return counts === 1 ? (opts.firearmTxns ?? 0) : (opts.payoutsDue ?? 0);
        }),
      },
    };
    retention.purgeForUser.mockImplementation(async () => {
      order.push('motivations.purge');
      return { filesRemoved: 2, filesFailed: 0, motivations: 1 };
    });
    const licenceCentre = { purgeForUser: jest.fn() };
    licenceCentre.purgeForUser.mockImplementation(async () => {
      order.push('licence.purge');
      return { credentials: 1, filesRemoved: 1, filesFailed: 0 };
    });
    const svc = new UsersService(
      prisma as never,
      {} as never,
      { resolveByEntity: jest.fn(), resolveBankDetailTasks: jest.fn() } as never,
      retention as never,
      licenceCentre as never,
      // And the pair that matters most: the identity document and the selfie
      // are encrypted files on disk, and a Prisma cascade cannot reach the
      // filesystem.
      { purgeKycFiles: jest.fn(async () => ({ removed: 0, failed: 0 })) } as never,
      // Closing an account without erasing the evidence.
      {
        close: jest.fn(async () => ({ userId: 'c', cancelledListingIds: [] })),
        canClose: jest.fn(async () => ({ canClose: true, restricted: false, blockers: [] })),
        assertReason: jest.fn((r: string) => r),
      } as never,
      // SessionService — closing an account revokes every live session.
      { revokeAllForUser: jest.fn(async () => 0) } as never,
      // CloudinaryService — profile photos.
      { uploadImage: jest.fn(async () => ({ url: 'https://cdn/x.jpg', publicId: 'x' })) } as never,
    );
    return { svc, prisma, retention, licenceCentre, order, s: () => scrubbed };
  }

  it('erases the Licence Centre even when the hard delete falls back to a scrub', async () => {
    // THE BRANCH THAT MATTERS. When a financial foreign key blocks the delete,
    // the User row SURVIVES and is scrubbed instead — so no cascade ever runs,
    // and a vault document would outlive the erasure request that was supposed
    // to remove it. purgeForUser deletes the rows explicitly for this reason.
    const { svc, licenceCentre } = build();
    await svc.deleteById('user_1');
    expect(licenceCentre.purgeForUser).toHaveBeenCalledTimes(1);
  });

  it('still scrubs the account when the licence purge throws', async () => {
    // The caller is a identity-provider webhook: an exception makes the identity provider retry forever
    // and the account is never dealt with at all.
    const { svc, licenceCentre, order } = build();
    licenceCentre.purgeForUser.mockRejectedValueOnce(new Error('disk gone'));
    await expect(svc.deleteById('user_1')).resolves.not.toThrow();
    expect(order).toContain('user.scrub');
  });

  it('NEVER hard-deletes the row', async () => {
    // ⚠️ THE WHOLE POINT. This used to attempt a hard delete FIRST and treat
    // the scrub as the catch — so the member with the cleanest record got the
    // most thorough wipe, and with them went their Complaint rows, every
    // ComplaintPhoto, their SupportTicket history and their LoginEvent trail,
    // all by cascade. Operator, 2026-08-22: "if a user commited a crime or
    // something they cant just vanish by deleting and wiping evidence."
    const { svc, prisma, order } = build();
    await svc.deleteById('user_1');
    expect(prisma.user.deleteMany).not.toHaveBeenCalled();
    expect(order).not.toContain('user.delete');
  });

  it('does not stamp isBanned — leaving is not misconduct', async () => {
    // It used to. Every admin view and every isBanned filter then read a
    // departure as an enforcement action, including the ones an admin uses to
    // find people we have actually banned.
    const { svc, s } = build();
    await svc.deleteById('user_1');
    expect(s()).not.toHaveProperty('isBanned');
  });

  it('HOLDS the identity when a firearm transfer needs Section C', async () => {
    // ⚠️ assembleSaps534Data builds Section C of the SAP 534 LIVE off this
    // row — firstName, lastName, idNumberEncrypted, phone, email and the
    // address block — and Transaction carries no identity snapshot. Nulling
    // them made a statutory firearm-transfer form unregenerable, with the
    // whole of Section C blank on re-download.
    const { svc, s } = build({ firearmTxns: 1 });
    await svc.deleteById('user_1');
    for (const k of [
      'firstName',
      'lastName',
      'idNumberEncrypted',
      'phone',
      'email',
      'addrStreet',
    ]) {
      expect(s()).not.toHaveProperty(k);
    }
    // The rest still goes.
    expect(s()).toMatchObject({ avatarUrl: null, kycIdStorageKey: null });
  });

  it('erases the identity when no firearm transfer is involved', async () => {
    const { svc, s } = build({ firearmTxns: 0 });
    await svc.deleteById('user_1');
    expect(s()).toMatchObject({
      firstName: null,
      lastName: null,
      idNumberEncrypted: null,
      phone: null,
      // ⚠️ .invalid is reserved by RFC 6761 so it can never resolve. A
      // made-up subdomain of a domain we own can be created by accident and
      // start accepting mail addressed to erased members.
      email: expect.stringContaining('@accounts.invalid'),
      phoneVerified: false,
    });
  });

  it('HOLDS the bank details while a payout is still owed', async () => {
    // hasBank() is the readiness predicate for every payout run. Clearing the
    // quartet while money is due makes it permanently unpayable, with no alert
    // and nobody left to re-collect the details from.
    const { svc, s } = build({ payoutsDue: 1 });
    await svc.deleteById('user_1');
    expect(s()).not.toHaveProperty('bankAccountNumber');
  });

  it('clears the bank details when nothing is owed', async () => {
    const { svc, s } = build({ payoutsDue: 0 });
    await svc.deleteById('user_1');
    expect(s()).toMatchObject({ bankAccountNumber: null, bankName: null });
  });

  it('silences every channel, because the row now survives', async () => {
    // Without this a cron could still address an erased member — at the
    // sentinel address.
    const { svc, s } = build();
    await svc.deleteById('user_1');
    expect(s()).toMatchObject({
      notifyEmailEnabled: false,
      notifySmsEnabled: false,
    });
  });

  it('removes the documents BEFORE scrubbing the row that points at them', async () => {
    // A cascade cannot reach the filesystem, and the scrub nulls the keys —
    // so the other order strands the encrypted files with nothing left
    // referencing them, invisible to the nightly sweep, which finds files
    // THROUGH rows.
    const { svc, retention, order } = build();
    await svc.deleteById('user_1');
    expect(retention.purgeForUser).toHaveBeenCalledWith('u-1');
    expect(order).toEqual([
      'motivations.purge',
      'licence.purge',
      'user.scrub',
    ]);
  });

  it('does not throw out of the webhook when the purge fails', async () => {
    // the identity provider retries forever on a non-2xx, and the account stays undeleted.
    const { svc, retention } = build();
    retention.purgeForUser.mockRejectedValueOnce(new Error('disk on fire'));
    await expect(svc.deleteById('user_1')).resolves.toBeUndefined();
  });

  it('skips the purge for a clerk id we never had a row for', async () => {
    const { svc, prisma, retention } = build();
    prisma.user.findFirst.mockResolvedValueOnce(null);
    await svc.deleteById('user_unknown');
    expect(retention.purgeForUser).not.toHaveBeenCalled();
  });
});

// Which surface "/" opens on. The interesting cases are the two that are not
// "save a value": NULL is a real choice (the site then opens on Community), and
// an unvalidated string must be a 400 rather than a Prisma type error surfacing
// as a 500.
describe('UsersService.updateStartSurface', () => {
  function makeService(update: jest.Mock) {
    const prisma = { user: { update } };
    const svc = new UsersService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    return { svc, prisma };
  }

  it('saves a chosen surface and returns what the row holds', async () => {
    const update = jest.fn().mockResolvedValue({ startSurface: 'AUCTION' });
    const { svc } = makeService(update);

    await expect(svc.updateStartSurface('u1', 'AUCTION')).resolves.toEqual({
      startSurface: 'AUCTION',
    });
    expect(update).toHaveBeenCalledWith({
      where: { id: 'u1' },
      data: { startSurface: 'AUCTION' },
      select: { startSurface: true },
    });
  });

  it('clears the choice with null, which restores the Community default', async () => {
    const update = jest.fn().mockResolvedValue({ startSurface: null });
    const { svc } = makeService(update);

    await expect(svc.updateStartSurface('u1', null)).resolves.toEqual({
      startSurface: null,
    });
    expect(update).toHaveBeenCalledWith({
      where: { id: 'u1' },
      data: { startSurface: null },
      select: { startSurface: true },
    });
  });

  it('rejects a value outside the enum instead of letting Prisma 500', async () => {
    const update = jest.fn();
    const { svc } = makeService(update);

    await expect(
      svc.updateStartSurface('u1', 'SHOP' as never),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(update).not.toHaveBeenCalled();
  });

  it('404s when the member no longer exists', async () => {
    const update = jest.fn().mockRejectedValue(new Error('P2025'));
    const { svc } = makeService(update);

    await expect(svc.updateStartSurface('gone', 'MARKETPLACE')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

describe('UsersService.updatePreferredLocale', () => {
  function makeService(update: jest.Mock) {
    const prisma = { user: { update } };
    const svc = new UsersService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    return { svc };
  }

  it('saves an accepted locale and returns what the row holds', async () => {
    const update = jest.fn().mockResolvedValue({ preferredLocale: 'af' });
    const { svc } = makeService(update);

    await expect(svc.updatePreferredLocale('u1', 'af')).resolves.toEqual({
      preferredLocale: 'af',
    });
    expect(update).toHaveBeenCalledWith({
      where: { id: 'u1' },
      data: { preferredLocale: 'af' },
      select: { preferredLocale: true },
    });
  });

  it('clears the account preference with null', async () => {
    const update = jest.fn().mockResolvedValue({ preferredLocale: null });
    const { svc } = makeService(update);

    await expect(svc.updatePreferredLocale('u1', null)).resolves.toEqual({
      preferredLocale: null,
    });
  });

  it('rejects an unsupported locale instead of letting Prisma 500', async () => {
    const update = jest.fn();
    const { svc } = makeService(update);

    await expect(
      svc.updatePreferredLocale('u1', 'fr' as never),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(update).not.toHaveBeenCalled();
  });

  it('404s when the member no longer exists', async () => {
    const update = jest.fn().mockRejectedValue(new Error('P2025'));
    const { svc } = makeService(update);

    await expect(svc.updatePreferredLocale('gone', 'en')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
