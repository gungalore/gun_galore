-- Two broad parent categories for community posts, plus an optional category
-- filter underneath them. `topic` holds one of the ordinary topic PostTypes
-- (Hiking, Firearms & Shooting, Camping & Bushcraft, ...). It is null for
-- every other post type and for a parent post shared without a sub-filter.

ALTER TYPE "PostType" ADD VALUE IF NOT EXISTS 'MEMES_FUNNIES';
ALTER TYPE "PostType" ADD VALUE IF NOT EXISTS 'EDUCATIONAL';

ALTER TABLE "Post" ADD COLUMN "topic" "PostType";

CREATE INDEX "Post_topic_idx" ON "Post"("topic");
