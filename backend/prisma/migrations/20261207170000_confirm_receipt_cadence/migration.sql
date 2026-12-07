-- Confirm-receipt fallback ladder (operator, 2026-12-07).
-- Phase 1 at 12h after delivery: push reminder, plus SMS when the buyer has no
-- push subscription or is not in the installed app. Phase 2 12h after phase 1:
-- SMS + email. Both are one-shot CAS stamps.
ALTER TABLE "Transaction" ADD COLUMN "buyerConfirmFinalNudgedAt" TIMESTAMP(3);

-- Durable "member is running the installed PWA" signal. Unknown/NULL is
-- treated as not installed, so the 12h SMS is the safe fallback.
ALTER TABLE "User" ADD COLUMN "pwaInstalledAt" TIMESTAMP(3);
