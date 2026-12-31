
-- AlterTable
ALTER TABLE "kyc_checks" ADD COLUMN     "check_aadhaar" TEXT,
ADD COLUMN     "check_error" TEXT,
ADD COLUMN     "check_name" TEXT,
ADD COLUMN     "check_name_match" TEXT,
ADD COLUMN     "check_name_score" DOUBLE PRECISION,
ADD COLUMN     "check_pan_status" TEXT,
ADD COLUMN     "check_ref" TEXT,
ADD COLUMN     "checked_at" TIMESTAMP(3);

