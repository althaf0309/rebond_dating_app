-- Metering of paid calls that survives a restart: when the paid time runs out, and when an app last said the call is connected.
ALTER TABLE "calls" ADD COLUMN "paid_until" TIMESTAMP(3),
ADD COLUMN "alive_at" TIMESTAMP(3);

CREATE INDEX "calls_ended_at_idx" ON "calls"("ended_at");
