import type { PrismaService } from '../prisma/prisma.service';
import { PaymentStatus } from '@prisma/client';

/**
 * A paid sale that still awaits a seller payout. Released (paid out) and
 * refunded sales no longer ask the seller for anything.
 */
export const ACTIVE_SALE_PAYMENT_STATUSES = [
  PaymentStatus.HELD,
  PaymentStatus.PENDING_ADMIN_VERIFICATION,
  PaymentStatus.DISPUTED,
] as const;

/**
 * The fields the payout gate calls "profile complete".
 *
 * These are the details a seller needs to be paid — legal name, verified
 * phone, delivery/pickup address, and the destination bank account. They are
 * NOT required to sign up, to browse, or to list: the first paid sale is what
 * makes them relevant. KYC is a separate gate (`kycStatus === VERIFIED`) and
 * is not part of this predicate.
 */
export interface SellerProfileFacts {
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  phoneVerified: boolean;
  addrStreet: string | null;
  addrCity: string | null;
  addrPostalCode: string | null;
  bankName: string | null;
  bankAccountHolder: string | null;
  bankAccountNumber: string | null;
  bankBranchCode: string | null;
  bankAccountType: string | null;
}

export function hasCompleteSellerProfile(u: SellerProfileFacts): boolean {
  return !!(
    u.firstName?.trim() &&
    u.lastName?.trim() &&
    u.phone?.trim() &&
    u.phoneVerified &&
    u.addrStreet?.trim() &&
    u.addrCity?.trim() &&
    u.addrPostalCode?.trim() &&
    u.bankName?.trim() &&
    u.bankAccountHolder?.trim() &&
    u.bankAccountNumber?.trim() &&
    u.bankBranchCode?.trim() &&
    u.bankAccountType
  );
}

/**
 * Stamp `profileCompletedAt` when an edit has supplied the last missing piece
 * of a complete seller profile. Idempotent, and never clears an existing stamp.
 * Called after profile, bank and phone saves (and after KYC fills in names).
 */
export async function markProfileCompleteIfEligible(
  prisma: PrismaService,
  userId: string,
): Promise<boolean> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      firstName: true,
      lastName: true,
      phone: true,
      phoneVerified: true,
      addrStreet: true,
      addrCity: true,
      addrPostalCode: true,
      bankName: true,
      bankAccountHolder: true,
      bankAccountNumber: true,
      bankBranchCode: true,
      bankAccountType: true,
      profileCompletedAt: true,
    },
  });
  if (!user || user.profileCompletedAt || !hasCompleteSellerProfile(user)) {
    return false;
  }
  await prisma.user.updateMany({
    where: { id: userId, profileCompletedAt: null },
    data: { profileCompletedAt: new Date() },
  });
  return true;
}
