-- Dating plans become Free, Standard, Premium, Platinum and Elite. Plus is renamed so existing
-- Plus accounts keep their plan as Standard.
ALTER TYPE "Plan" RENAME VALUE 'PLUS' TO 'STANDARD';
ALTER TYPE "Plan" ADD VALUE 'PLATINUM' BEFORE 'ELITE';

-- Calling area: private chats without a match.
ALTER TYPE "RoomType" ADD VALUE 'TALK';

ALTER TABLE "users"
  ADD COLUMN "free_boosts_used" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "free_boost_week" TIMESTAMP(3),
  ADD COLUMN "sparks" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "talk_available" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "calls"
  ADD COLUMN "talk" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "sparks" INTEGER NOT NULL DEFAULT 0;
