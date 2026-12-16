import { computeCompleteness } from './users.controller';
import { hasCompleteSellerProfile } from './profile-completion';

const base = {
  firstName: null as string | null,
  lastName: null as string | null,
  phone: '+27820000000' as string | null,
  phoneVerified: true,
  addrStreet: null as string | null,
  addrCity: null as string | null,
  addrPostalCode: null as string | null,
  addrLat: null as number | null,
  addrLng: null as number | null,
  bankName: null as string | null,
  bankAccountNumber: null as string | null,
  bankBranchCode: null as string | null,
  bankAccountHolder: null as string | null,
  bankAccountType: null as string | null,
  kycStatus: 'NONE',
  kycIdVerifiedAt: null as Date | null,
};

describe('profile completeness — information only when required', () => {
  it('treats a verified buyer as complete with no address or banking', () => {
    const out = computeCompleteness({ ...base, hasActiveSale: false });
    expect(out).toEqual({ percent: 100, missing: [], shape: 'buyer' });
  });

  it('still asks a buyer to verify their phone', () => {
    const out = computeCompleteness({
      ...base,
      phoneVerified: false,
      hasActiveSale: false,
    });
    expect(out).toEqual({ percent: 0, missing: ['phone'], shape: 'buyer' });
  });

  it('starts the five-section seller requirements only during an active paid sale', () => {
    const beforeSale = computeCompleteness({ ...base, hasActiveSale: false });
    expect(beforeSale.shape).toBe('buyer');
    expect(beforeSale.missing).toEqual([]);

    const afterSale = computeCompleteness({ ...base, hasActiveSale: true });
    expect(afterSale.shape).toBe('seller');
    expect(afterSale.percent).toBe(0);
    expect(afterSale.missing).toEqual([
      'name',
      'address',
      'banking',
      'identity',
      'verification',
    ]);
  });

  it('marks the seller complete once the four profile sections and verification are done', () => {
    const out = computeCompleteness({
      ...base,
      firstName: 'Ada',
      lastName: 'Lovelace',
      addrStreet: '1 Main Road',
      addrCity: 'Cape Town',
      addrPostalCode: '8001',
      bankName: 'FNB',
      bankAccountHolder: 'Ada Lovelace',
      bankAccountNumber: '62000000001',
      bankBranchCode: '250655',
      bankAccountType: 'cheque',
      kycStatus: 'VERIFIED',
      kycIdVerifiedAt: new Date(),
      hasActiveSale: true,
    });
    expect(out).toEqual({ percent: 100, missing: [], shape: 'seller' });
  });
});

describe('hasCompleteSellerProfile', () => {
  const complete = {
    firstName: 'Ada',
    lastName: 'Lovelace',
    phone: '+27820000000',
    phoneVerified: true,
    addrStreet: '1 Main Road',
    addrCity: 'Cape Town',
    addrPostalCode: '8001',
    bankName: 'FNB',
    bankAccountHolder: 'Ada Lovelace',
    bankAccountNumber: '62000000001',
    bankBranchCode: '250655',
    bankAccountType: 'cheque',
  };

  it('is true only when every payout-profile section is present', () => {
    expect(hasCompleteSellerProfile(complete)).toBe(true);
    expect(hasCompleteSellerProfile({ ...complete, bankAccountType: null })).toBe(
      false,
    );
    expect(hasCompleteSellerProfile({ ...complete, phoneVerified: false })).toBe(
      false,
    );
    expect(hasCompleteSellerProfile({ ...complete, addrCity: null })).toBe(false);
  });
});
