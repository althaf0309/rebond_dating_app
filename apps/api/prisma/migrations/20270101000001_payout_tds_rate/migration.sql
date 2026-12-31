
-- AlterTable
ALTER TABLE "payouts" ADD COLUMN     "tds_rate_bps" INTEGER NOT NULL DEFAULT 0;


-- Earlier payouts with TDS were all at the 194-O default of 0.1%.
UPDATE "payouts" SET "tds_rate_bps" = 10 WHERE "tds_paise" > 0;
