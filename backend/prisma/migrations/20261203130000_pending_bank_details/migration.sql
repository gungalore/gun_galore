-- Pending bank change, awaiting BANV (operator, 2026-12-03).
--
-- On the Peach payout rail the account must pass bank-account verification
-- BEFORE it becomes the payout destination: "BANV has to pass for the system to
-- accept the banking details; if it does not match the system must refuse to
-- take the new details."
--
-- BANV is asynchronous (the verdict arrives on /payments/webhook/peach-banv), so
-- a submitted change cannot be refused at submit time. It is parked in these
-- columns while the live bank* columns keep the last VERIFIED account. On PASS
-- the webhook promotes them; on mismatch it clears them and the previously
-- verified account stays exactly as it was.
--
-- No back-fill: NULL means "no change in flight", which is every existing row.

ALTER TABLE "User"
  ADD COLUMN "pendingBankName" TEXT,
  ADD COLUMN "pendingBankAccountHolder" TEXT,
  ADD COLUMN "pendingBankAccountNumber" TEXT,
  ADD COLUMN "pendingBankBranchCode" TEXT,
  ADD COLUMN "pendingBankAccountType" TEXT,
  ADD COLUMN "pendingBankRequestedAt" TIMESTAMP(3);
