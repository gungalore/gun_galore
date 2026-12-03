jest.mock('meilisearch', () => ({ Meilisearch: class {} }));

import { TransactionsService } from './transactions.service';

// ⚠️ ON PEACH, A BANK CHANGE IS ONLY ACCEPTED WHEN BANV PASSES.
//
// Operator, 2026-12-03: "if the payout has not fired then changing bank details
// is fine. But BANV has to pass for the system to accept the banking details on
// PEACH. If it does not match the system must refuse to take the new details."
//
// BANV is asynchronous, so the change is parked in the pendingBank* columns and
// the verdict decides it:
//   PASS      → the pending set is PROMOTED into the live bank* columns.
//   MISMATCH  → the pending set is DISCARDED and the account already on file is
//               untouched — including its bankVerifiedAt. Nulling that would
//               take a good account offline because somebody typed a wrong
//               number.
//
// The verdict is read back from the Payouts API, never trusted from the body —
// that rule is pinned in peach-unsigned-webhooks.spec.ts and is not re-tested
// here. The API's result carries the match flags at the TOP level (see
// PeachService.getBankVerificationResult), so the stubs below are flat.

function makeService() {
  const userUpdate = jest.fn().mockResolvedValue({});
  const alertCreate = jest.fn().mockResolvedValue({});
  const resolveByEntity = jest.fn().mockResolvedValue(1);
  const resolveBankDetailTasks = jest.fn().mockResolvedValue(1);

  const pendingUser = {
    id: 'user-1',
    username: 'seller',
    email: 's@example.com',
    firstName: 'S',
    phone: null,
    // The previously VERIFIED account, still the payout destination.
    bankVerifiedAt: new Date('2026-11-01T10:00:00Z'),
    pendingBankName: 'FNB',
    pendingBankAccountHolder: 'S Seller',
    pendingBankAccountNumber: '62000000001',
    pendingBankBranchCode: '250655',
    pendingBankAccountType: 'cheque',
    pendingBankRequestedAt: new Date('2026-12-03T09:00:00Z'),
  };

  const prisma = {
    user: {
      findUnique: jest.fn().mockResolvedValue(pendingUser),
      update: userUpdate,
    },
    adminAlert: { create: alertCreate },
  };

  const peach = {
    parseBanvWebhook: jest.fn(() => ({
      bankVerificationId: 'banv-1',
      status: 'successful',
      resultCode: '0',
      matches: {},
    })),
    getBankVerificationResult: jest.fn(),
  };

  const svc = Object.create(TransactionsService.prototype) as Record<string, any>;
  Object.assign(svc, {
    prisma,
    peach,
    logger: { log: jest.fn(), warn: jest.fn(), error: jest.fn() },
    notifications: {
      bankVerificationPassed: jest.fn().mockResolvedValue(undefined),
      bankVerificationFailed: jest.fn().mockResolvedValue(undefined),
      resolveByEntity,
      resolveBankDetailTasks,
    },
  });
  return {
    svc: svc as TransactionsService,
    prisma,
    peach,
    userUpdate,
    alertCreate,
    resolveByEntity,
    resolveBankDetailTasks,
  };
}

const PASS_FLAGS = {
  accountNumber: 'positive' as const,
  idNumber: 'positive' as const,
  accountOpen: 'positive' as const,
  accountAcceptsCredits: 'positive' as const,
};

describe('Peach BANV — a pending bank change', () => {
  it('PROMOTES the pending account into the live columns only on PASS', async () => {
    const { svc, peach, userUpdate, resolveByEntity, resolveBankDetailTasks } =
      makeService();
    peach.getBankVerificationResult.mockResolvedValue({
      status: 'successful',
      resultCode: '0',
      ...PASS_FLAGS,
    });

    await svc.handlePeachBanvWebhook({});

    expect(userUpdate).toHaveBeenCalledTimes(1);
    const data = userUpdate.mock.calls[0][0].data;
    expect(data).toMatchObject({
      bankName: 'FNB',
      bankAccountHolder: 'S Seller',
      bankAccountNumber: '62000000001',
      bankBranchCode: '250655',
      bankAccountType: 'cheque',
      pendingBankName: null,
      pendingBankAccountNumber: null,
      pendingBankAccountHolder: null,
      pendingBankRequestedAt: null,
    });
    expect(data.bankVerifiedAt).toBeInstanceOf(Date);
    expect(String(data.bankAvsResult)).toMatch(/^PASS:/);
    // The change is now the account on file, so the "we need bank details"
    // task is genuinely satisfied.
    expect(resolveByEntity).toHaveBeenCalledWith('bank', 'user-1');
    expect(resolveBankDetailTasks).toHaveBeenCalledWith('user-1');
  });

  it('REFUSES the new details on a MISMATCH and leaves the verified account alone', async () => {
    const { svc, peach, userUpdate, alertCreate } = makeService();
    peach.getBankVerificationResult.mockResolvedValue({
      status: 'successful',
      resultCode: '0',
      // The account exists but is not held by this ID: the ownership check.
      ...PASS_FLAGS,
      idNumber: 'negative',
    });

    await svc.handlePeachBanvWebhook({});

    const data = userUpdate.mock.calls[0][0].data;
    // The pending set is thrown away ...
    expect(data).toMatchObject({
      pendingBankAccountNumber: null,
      pendingBankRequestedAt: null,
    });
    // ... and the account already on file is NOT un-verified and NOT replaced.
    expect(data).not.toHaveProperty('bankVerifiedAt');
    expect(data).not.toHaveProperty('bankAccountNumber');
    expect(String(data.bankAvsResult)).toMatch(/^MISMATCH:/);
    expect(alertCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          type: 'BANK_VERIFY_MISMATCH',
          context: expect.stringContaining('CHANGE was REJECTED'),
        }),
      }),
    );
  });

  it('REFUSES the new details on a FAILED verification too', async () => {
    const { svc, peach, userUpdate } = makeService();
    peach.getBankVerificationResult.mockResolvedValue({
      status: 'failed',
      resultCode: '2001.002.106',
      ...PASS_FLAGS,
    });

    await svc.handlePeachBanvWebhook({});

    const data = userUpdate.mock.calls[0][0].data;
    expect(data).toMatchObject({ pendingBankRequestedAt: null });
    expect(data).not.toHaveProperty('bankVerifiedAt');
    expect(String(data.bankAvsResult)).toMatch(/^FAILED:/);
  });

  it('keeps the old behaviour when there is NO pending change', async () => {
    // Verifying the account already on file: a mismatch must still un-verify it,
    // because that account is the thing that failed.
    const { svc, prisma, peach, userUpdate } = makeService();
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-2',
      username: 'seller2',
      email: 's2@example.com',
      firstName: 'S',
      phone: null,
      bankVerifiedAt: null,
      pendingBankRequestedAt: null,
    });
    peach.getBankVerificationResult.mockResolvedValue({
      status: 'successful',
      resultCode: '0',
      ...PASS_FLAGS,
      idNumber: 'negative',
    });

    await svc.handlePeachBanvWebhook({});

    expect(userUpdate.mock.calls[0][0].data).toMatchObject({
      bankVerifiedAt: null,
    });
  });
});
