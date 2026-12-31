-- Calling-area avatars, and video calls that dropped to voice after the face check.
CREATE TYPE "AvatarStatus" AS ENUM ('NONE', 'PENDING', 'READY', 'FAILED');

ALTER TABLE "calls" ADD COLUMN "video_off_at" TIMESTAMP(3);

ALTER TABLE "users" ADD COLUMN "avatar_at" TIMESTAMP(3),
ADD COLUMN "avatar_consent_at" TIMESTAMP(3),
ADD COLUMN "avatar_id" UUID,
ADD COLUMN "avatar_status" "AvatarStatus" NOT NULL DEFAULT 'NONE';
