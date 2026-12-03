// ⚠️ ON PEACH, UNVERIFIED BANKING DETAILS ARE NOT ACCEPTED.
//
// Operator, 2026-12-03: "if the payout has not fired then changing bank details
// is fine. But BANV has to pass for the system to accept the banking details on
// PEACH. If it does not match the system must refuse to take the new details."
//
// BANV is asynchronous, so this is enforced by PARKING the submitted quartet in
// the pendingBank* columns while the live bank* columns (the payout
// destination) keep the last verified account. The webhook promotes it on PASS
// and throws it away on a mismatch — see banv-pending-change.spec.ts.
//
// This spec pins the save side: gate on → park, gate off → save live (the Ozow
// rail and members with no SA ID on file, whose details BANV could never
// verify).

import { UsersService } from './users.service';

function makeService(opts: { canVerify: boolean }) {
  const userUpdate = jest.fn().mockResolvedValue({ id: 'u1' });
  const prisma = {
    user: {
      findUnique: jest.fn().mockResolvedValue({ id: 'u1' }),
      update: userUpdate,
    },
  };
  const banv = {
    canVerify: jest.fn().mockResolvedValue(opts.canVerify),
    request: jest.fn().mockResolvedValue(undefined),
  };
  const svc = new UsersService(
    prisma as never,
    {} as never,
    {
      resolveByEntity: jest.fn(),
      resolveBankDetailTasks: jest.fn(),
    } as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    banv as never,
  );
  return { svc, prisma, userUpdate, banv };
}

const DTO = {
  bankName: 'FNB',
  bankAccountHolder: 'S Seller',
  bankAccountNumber: '62000000001',
  bankBranchCode: '250655',
  bankAccountType: 'cheque' as const,
};

describe('UsersService.updateBankDetails — BANV gate', () => {
  it('PARKS the change instead of accepting it when BANV applies', async () => {
    const { svc, userUpdate, banv } = makeService({ canVerify: true });

    await svc.updateBankDetails('u1', DTO);

    const data = userUpdate.mock.calls[0][0].data;
    expect(data).toMatchObject({
      pendingBankName: 'FNB',
      pendingBankAccountNumber: '62000000001',
      pendingBankAccountHolder: 'S Seller',
      pendingBankBranchCode: '250655',
      pendingBankAccountType: 'cheque',
    });
    expect(data.pendingBankRequestedAt).toBeInstanceOf(Date);
    // The payout destination is NOT touched — no live column, and no clearing
    // of the verification stamp that belongs to the account already on file.
    expect(data).not.toHaveProperty('bankAccountNumber');
    expect(data).not.toHaveProperty('bankName');
    expect(data).not.toHaveProperty('bankVerifiedAt');
    expect(banv.request).toHaveBeenCalledWith('u1');
  });

  it('saves straight to the live columns when BANV cannot verify (Ozow rail / no SA ID)', async () => {
    const { svc, userUpdate } = makeService({ canVerify: false });

    await svc.updateBankDetails('u1', DTO);

    const data = userUpdate.mock.calls[0][0].data;
    expect(data).toMatchObject({
      bankName: 'FNB',
      bankAccountNumber: '62000000001',
      // A new unverified account: the stamp is cleared so the payout gate sees
      // it as unverified until something verifies it.
      bankVerifiedAt: null,
    });
    expect(data).not.toHaveProperty('pendingBankRequestedAt');
  });

  it('still validates the account number before either path runs', async () => {
    const { svc, userUpdate } = makeService({ canVerify: true });

    await expect(
      svc.updateBankDetails('u1', { ...DTO, bankAccountNumber: '12' }),
    ).rejects.toThrow(/account number/i);
    expect(userUpdate).not.toHaveBeenCalled();
  });
});
