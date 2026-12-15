import { PaymentProvider } from '@prisma/client';

/**
 * The Peach pre-authorisation (PA) fields the lifecycle checks read. Keep this
 * structural so both a full Transaction row and a narrow Prisma select satisfy
 * it without importing the whole generated type.
 */
export interface PeachPreauthLike {
  paymentProvider?: PaymentProvider | null;
  peachPreauthAuthorisedAt?: Date | null;
  peachPreauthCapturedAt?: Date | null;
  peachPreauthReversedAt?: Date | null;
}

/**
 * True while a Peach card payment is only AUTHORISED: the buyer has a hold on
 * their card but no money has been captured and no settlement/payout exists.
 * In this state the only legal money-out operation is a reversal (RV); a
 * refund (RF) is rejected by Peach for an uncaptured pre-authorisation.
 */
export function isOpenPeachPreauth(tx: PeachPreauthLike): boolean {
  return (
    tx.paymentProvider === PaymentProvider.PEACH &&
    !!tx.peachPreauthAuthorisedAt &&
    !tx.peachPreauthCapturedAt &&
    !tx.peachPreauthReversedAt
  );
}

/** True once a Peach pre-authorisation has been captured (money moved). */
export function isCapturedPeachPreauth(tx: PeachPreauthLike): boolean {
  return !!tx.peachPreauthCapturedAt && !tx.peachPreauthReversedAt;
}
