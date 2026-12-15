-- Peach card pre-authorisation (PA) lifecycle for single-item checkouts.
-- An authorised PA is not captured money: no settlement or seller payout has
-- happened until the seller accepts and the Card API CP call succeeds.
-- Reversal (RV) records the release of an uncaptured authorisation.
ALTER TABLE "Transaction" ADD COLUMN "peachPreauthAuthorisedAt" TIMESTAMP(3);
ALTER TABLE "Transaction" ADD COLUMN "peachPreauthCapturedAt" TIMESTAMP(3);
ALTER TABLE "Transaction" ADD COLUMN "peachPreauthCaptureId" TEXT;
ALTER TABLE "Transaction" ADD COLUMN "peachPreauthReversedAt" TIMESTAMP(3);
ALTER TABLE "Transaction" ADD COLUMN "peachPreauthReverseId" TEXT;
