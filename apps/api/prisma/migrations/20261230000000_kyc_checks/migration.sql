
-- AlterTable
ALTER TABLE "users" ADD COLUMN     "kyc_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "kyc_checks" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "status" "ReviewStatus" NOT NULL DEFAULT 'PENDING',
    "pan_enc" TEXT NOT NULL,
    "pan_hash" TEXT NOT NULL,
    "pan_last4" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "reject_reason" TEXT,
    "admin_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewed_at" TIMESTAMP(3),

    CONSTRAINT "kyc_checks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "kyc_checks_user_id_created_at_idx" ON "kyc_checks"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "kyc_checks_status_created_at_idx" ON "kyc_checks"("status", "created_at");

-- CreateIndex
CREATE INDEX "kyc_checks_pan_hash_idx" ON "kyc_checks"("pan_hash");

-- AddForeignKey
ALTER TABLE "kyc_checks" ADD CONSTRAINT "kyc_checks_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Taking calls now needs approved KYC, and nobody has it yet.
UPDATE "users" SET "talk_available" = false WHERE "kyc_at" IS NULL;
