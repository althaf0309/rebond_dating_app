-- TDS on withdrawals of call earnings.
ALTER TABLE "payouts" ADD COLUMN "tds_paise" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "tds_year" TEXT;

-- Earlier payouts belong to the financial year (April to March, IST) they were asked for in.
UPDATE "payouts" SET "tds_year" = (
  SELECT CASE WHEN EXTRACT(MONTH FROM t) >= 4 THEN EXTRACT(YEAR FROM t)::int ELSE EXTRACT(YEAR FROM t)::int - 1 END || '-' ||
         LPAD(((CASE WHEN EXTRACT(MONTH FROM t) >= 4 THEN EXTRACT(YEAR FROM t)::int ELSE EXTRACT(YEAR FROM t)::int - 1 END + 1) % 100)::text, 2, '0')
  FROM (SELECT "created_at" + INTERVAL '5 hours 30 minutes' AS t) s
);
ALTER TABLE "payouts" ALTER COLUMN "tds_year" SET NOT NULL;
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_tds_check" CHECK ("tds_paise" >= 0 AND "tds_paise" <= "amount_paise");

-- CreateIndex
CREATE INDEX "payouts_user_id_tds_year_idx" ON "payouts"("user_id", "tds_year");

-- CreateIndex
CREATE INDEX "payouts_created_at_idx" ON "payouts"("created_at");
