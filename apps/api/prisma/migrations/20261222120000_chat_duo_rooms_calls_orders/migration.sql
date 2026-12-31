-- CreateEnum
CREATE TYPE "MessageKind" AS ENUM ('TEXT', 'PHOTO', 'VOICE', 'DATE');

-- CreateEnum
CREATE TYPE "InviteStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED');

-- CreateEnum
CREATE TYPE "CallStatus" AS ENUM ('RINGING', 'ANSWERED', 'MISSED', 'DECLINED');

-- CreateEnum
CREATE TYPE "OrderStatus" AS ENUM ('CREATED', 'PAID', 'FAILED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "RoomType" ADD VALUE 'DUO';
ALTER TYPE "RoomType" ADD VALUE 'GROUP';

-- AlterTable
ALTER TABLE "likes" ADD COLUMN     "bouquet" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "messages" ADD COLUMN     "duration_ms" INTEGER,
ADD COLUMN     "kind" "MessageKind" NOT NULL DEFAULT 'TEXT',
ADD COLUMN     "media_id" UUID,
ADD COLUMN     "meta" JSONB,
ALTER COLUMN "body" SET DEFAULT '';

-- AlterTable
ALTER TABLE "room_members" ADD COLUMN     "hidden_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "rooms" ADD COLUMN     "name" TEXT,
ADD COLUMN     "owner_id" UUID;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "boost_until" TIMESTAMP(3),
ADD COLUMN     "boosts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "bouquets" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "calls_from" TIMESTAMP(3),
ADD COLUMN     "calls_until" TIMESTAMP(3),
ADD COLUMN     "plan_expires_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "date_checkins" (
    "message_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "met" BOOLEAN NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "date_checkins_pkey" PRIMARY KEY ("message_id","user_id")
);

-- CreateTable
CREATE TABLE "room_invites" (
    "id" UUID NOT NULL,
    "room_id" UUID NOT NULL,
    "from_id" UUID NOT NULL,
    "to_id" UUID NOT NULL,
    "status" "InviteStatus" NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "room_invites_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "duos" (
    "id" UUID NOT NULL,
    "user_a_id" UUID NOT NULL,
    "user_b_id" UUID NOT NULL,
    "line" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ended_at" TIMESTAMP(3),

    CONSTRAINT "duos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "duo_likes" (
    "from_duo_id" UUID NOT NULL,
    "to_duo_id" UUID NOT NULL,
    "liked_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "duo_likes_pkey" PRIMARY KEY ("from_duo_id","to_duo_id")
);

-- CreateTable
CREATE TABLE "duo_matches" (
    "id" UUID NOT NULL,
    "duo_a_id" UUID NOT NULL,
    "duo_b_id" UUID NOT NULL,
    "room_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "duo_matches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "calls" (
    "id" UUID NOT NULL,
    "room_id" UUID NOT NULL,
    "caller_id" UUID NOT NULL,
    "callee_id" UUID NOT NULL,
    "video" BOOLEAN NOT NULL,
    "status" "CallStatus" NOT NULL DEFAULT 'RINGING',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "answered_at" TIMESTAMP(3),
    "ended_at" TIMESTAMP(3),

    CONSTRAINT "calls_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "orders" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "sku" TEXT NOT NULL,
    "amount_inr" INTEGER NOT NULL,
    "provider" TEXT NOT NULL,
    "provider_order_id" TEXT,
    "provider_payment_id" TEXT,
    "status" "OrderStatus" NOT NULL DEFAULT 'CREATED',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paid_at" TIMESTAMP(3),

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "room_invites_to_id_status_idx" ON "room_invites"("to_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "room_invites_room_id_to_id_key" ON "room_invites"("room_id", "to_id");

-- CreateIndex
CREATE INDEX "duos_user_a_id_idx" ON "duos"("user_a_id");

-- CreateIndex
CREATE INDEX "duos_user_b_id_idx" ON "duos"("user_b_id");

-- CreateIndex
CREATE INDEX "duo_likes_to_duo_id_idx" ON "duo_likes"("to_duo_id");

-- CreateIndex
CREATE UNIQUE INDEX "duo_matches_room_id_key" ON "duo_matches"("room_id");

-- CreateIndex
CREATE UNIQUE INDEX "duo_matches_duo_a_id_duo_b_id_key" ON "duo_matches"("duo_a_id", "duo_b_id");

-- CreateIndex
CREATE INDEX "calls_caller_id_created_at_idx" ON "calls"("caller_id", "created_at");

-- CreateIndex
CREATE INDEX "calls_callee_id_created_at_idx" ON "calls"("callee_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "orders_provider_order_id_key" ON "orders"("provider_order_id");

-- CreateIndex
CREATE INDEX "orders_user_id_created_at_idx" ON "orders"("user_id", "created_at");

-- AddForeignKey
ALTER TABLE "date_checkins" ADD CONSTRAINT "date_checkins_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_invites" ADD CONSTRAINT "room_invites_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "duo_matches" ADD CONSTRAINT "duo_matches_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calls" ADD CONSTRAINT "calls_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;
