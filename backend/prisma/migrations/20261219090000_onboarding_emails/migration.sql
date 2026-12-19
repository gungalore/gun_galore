-- One-time onboarding email claims. Welcome is not backfilled: existing
-- verified customers are deliberately included in the one-time catch-up.
ALTER TABLE "User"
  ADD COLUMN "welcomeEmailSentAt" TIMESTAMP(3),
  ADD COLUMN "firstListingLiveEmailSentAt" TIMESTAMP(3);

-- Do not call a later listing an existing seller's "first". Only users who
-- already had a listing reach ACTIVE (listedAt) are grandfathered.
UPDATE "User" AS u
SET "firstListingLiveEmailSentAt" = (
  SELECT MIN(l."listedAt")
  FROM "Listing" AS l
  WHERE l."sellerId" = u.id AND l."listedAt" IS NOT NULL
)
WHERE EXISTS (
  SELECT 1 FROM "Listing" AS l
  WHERE l."sellerId" = u.id AND l."listedAt" IS NOT NULL
);
