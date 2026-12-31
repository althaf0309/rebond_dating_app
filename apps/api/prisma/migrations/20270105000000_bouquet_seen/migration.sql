-- When the bouquet animation was shown. Bouquets sent before this was added count as seen.
ALTER TABLE "likes" ADD COLUMN "bouquet_seen_at" TIMESTAMP(3);
UPDATE "likes" SET "bouquet_seen_at" = "created_at" WHERE "bouquet";
