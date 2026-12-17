-- Optional seller permission to share the full pickup address with the buyer
-- for an accepted, paid PRIVATE_ARRANGE handover. Defaults off for every
-- existing and new listing; it is never part of the public listing contract.
ALTER TABLE "Listing" ADD COLUMN "sharePickupAddress" BOOLEAN NOT NULL DEFAULT false;
