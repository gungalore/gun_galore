-- Multi-item offers (operator, 2026-12-09). Offer.offerAmount and
-- Offer.counterAmount become PER-ITEM amounts; Offer.quantity carries the
-- number of units the buyer is offering for, so the payable total is
-- (counterAmount ?? offerAmount) * quantity.
--
-- Existing rows are single-item negotiations: the NOT NULL column default
-- backfills every one of them to 1, which keeps their totals and their
-- checkout/payment behaviour byte-for-byte unchanged.
ALTER TABLE "Offer" ADD COLUMN "quantity" INTEGER NOT NULL DEFAULT 1;
