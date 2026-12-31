-- More about you: single-choice details from the shared DETAILS catalog.
ALTER TABLE "profiles" ADD COLUMN "details" JSONB NOT NULL DEFAULT '{}';
