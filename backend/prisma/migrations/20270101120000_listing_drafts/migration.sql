-- Server-side Sell draft with staged media (photos + firearm proofs).
-- No backfill: existing sellers simply have no draft row.

CREATE TYPE "ListingDraftMediaKind" AS ENUM ('LISTING_IMAGE', 'SERIAL_PROOF', 'LICENCE_PROOF');

CREATE TABLE "ListingDraft" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "step" INTEGER NOT NULL DEFAULT 1,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "schemaVersion" INTEGER NOT NULL DEFAULT 1,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ListingDraft_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ListingDraftMedia" (
    "id" TEXT NOT NULL,
    "draftId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" "ListingDraftMediaKind" NOT NULL,
    "url" TEXT NOT NULL,
    "publicId" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ListingDraftMedia_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ListingDraft_userId_key" ON "ListingDraft"("userId");
CREATE INDEX "ListingDraft_expiresAt_idx" ON "ListingDraft"("expiresAt");
CREATE INDEX "ListingDraftMedia_draftId_kind_position_idx" ON "ListingDraftMedia"("draftId", "kind", "position");
CREATE INDEX "ListingDraftMedia_userId_idx" ON "ListingDraftMedia"("userId");

ALTER TABLE "ListingDraft" ADD CONSTRAINT "ListingDraft_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ListingDraftMedia" ADD CONSTRAINT "ListingDraftMedia_draftId_fkey"
  FOREIGN KEY ("draftId") REFERENCES "ListingDraft"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ListingDraftMedia" ADD CONSTRAINT "ListingDraftMedia_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
