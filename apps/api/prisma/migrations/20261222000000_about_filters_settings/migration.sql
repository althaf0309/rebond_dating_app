-- AlterTable
ALTER TABLE "preferences" ADD COLUMN     "filters" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "profiles" ADD COLUMN     "children" TEXT,
ADD COLUMN     "drinking" TEXT,
ADD COLUMN     "education" TEXT,
ADD COLUMN     "family_plans" TEXT,
ADD COLUMN     "height_cm" INTEGER,
ADD COLUMN     "politics" TEXT,
ADD COLUMN     "relationship_type" TEXT,
ADD COLUMN     "religion" TEXT,
ADD COLUMN     "sensitive_consent_at" TIMESTAMP(3),
ADD COLUMN     "smoking" TEXT,
ADD COLUMN     "work" TEXT;

-- CreateTable
CREATE TABLE "settings" (
    "user_id" UUID NOT NULL,
    "show_last_active" BOOLEAN NOT NULL DEFAULT true,
    "read_receipts" BOOLEAN NOT NULL DEFAULT true,
    "comment_filter" BOOLEAN NOT NULL DEFAULT true,
    "hidden_words" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "notify_likes" BOOLEAN NOT NULL DEFAULT true,
    "notify_matches" BOOLEAN NOT NULL DEFAULT true,
    "notify_messages" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "settings_pkey" PRIMARY KEY ("user_id")
);

-- AddForeignKey
ALTER TABLE "settings" ADD CONSTRAINT "settings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
