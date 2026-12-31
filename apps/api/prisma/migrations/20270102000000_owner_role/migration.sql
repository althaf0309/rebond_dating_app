-- AlterEnum
ALTER TYPE "AdminRole" ADD VALUE 'OWNER';


-- AlterTable
ALTER TABLE "admin_users" ADD COLUMN     "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "last_login_at" TIMESTAMP(3);

