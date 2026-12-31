-- AlterEnum
ALTER TYPE "PayoutStatus" ADD VALUE 'SENDING';
ALTER TYPE "PayoutStatus" ADD VALUE 'FAILED';

-- AlterTable
ALTER TABLE "payouts" ADD COLUMN "provider_payout_id" TEXT,
ADD COLUMN "provider_status" TEXT,
ADD COLUMN "sent_at" TIMESTAMP(3);

-- CreateIndex
CREATE UNIQUE INDEX "payouts_provider_payout_id_key" ON "payouts"("provider_payout_id");
