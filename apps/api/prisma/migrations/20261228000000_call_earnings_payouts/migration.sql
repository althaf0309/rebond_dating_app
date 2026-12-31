-- CreateEnum
CREATE TYPE "PayoutStatus" AS ENUM ('REQUESTED', 'PAID', 'REJECTED');

-- AlterTable
ALTER TABLE "calls" ADD COLUMN     "earner_paise" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "platform_paise" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "profit_paise" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "running_paise" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "value_paise" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "earnings_paise" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "spark_paise" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "payouts" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "upi_id" TEXT NOT NULL,
    "status" "PayoutStatus" NOT NULL DEFAULT 'REQUESTED',
    "reference" TEXT,
    "admin_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_at" TIMESTAMP(3),

    CONSTRAINT "payouts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "payouts_status_created_at_idx" ON "payouts"("status", "created_at");

-- CreateIndex
CREATE INDEX "payouts_user_id_created_at_idx" ON "payouts"("user_id", "created_at");


-- Sparks bought before this change get the smallest pack's price (Rs 399 for 140), so spending them has a value.
UPDATE "users" SET "spark_paise" = ROUND("sparks" * 39900.0 / 140) WHERE "sparks" > 0;

-- Balances never go below zero, whatever the code does.
ALTER TABLE "users" ADD CONSTRAINT "users_balances_check" CHECK ("sparks" >= 0 AND "spark_paise" >= 0 AND "earnings_paise" >= 0);
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_amount_check" CHECK ("amount_paise" > 0);
