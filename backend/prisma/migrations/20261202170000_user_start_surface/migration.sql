-- Per-member start surface (operator, 2026-12-02).
--
-- The storefront is three destinations (Marketplace / Auction / Community).
-- `startSurface` is the surface "/" opens on for that member. NULL means "never
-- chosen" and the app opens on COMMUNITY — that is a real state, not a missing
-- value, so there is NO back-fill here.
--
-- The value is mirrored into the non-httpOnly `gg_surface` cookie because the
-- redirect runs in edge middleware, which cannot reach the database. The cookie
-- is a cache of this column; this column is the source of truth.

-- CreateEnum
CREATE TYPE "SurfacePreference" AS ENUM ('MARKETPLACE', 'AUCTION', 'COMMUNITY');

-- AlterTable
ALTER TABLE "User" ADD COLUMN "startSurface" "SurfacePreference";
