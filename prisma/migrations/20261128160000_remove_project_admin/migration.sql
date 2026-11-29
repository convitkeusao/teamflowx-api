BEGIN;

LOCK TABLE "memberships" IN ACCESS EXCLUSIVE MODE;
UPDATE "memberships" SET "role" = 'MEMBER' WHERE "role" = 'ADMIN';

DROP INDEX "memberships_one_owner_per_group_idx";
ALTER TABLE "memberships" ALTER COLUMN "role" DROP DEFAULT;
ALTER TYPE "group_role" RENAME TO "group_role_old";
CREATE TYPE "group_role" AS ENUM ('OWNER', 'MEMBER', 'VIEWER');
ALTER TABLE "memberships"
    ALTER COLUMN "role" TYPE "group_role" USING ("role"::text::"group_role");
ALTER TABLE "memberships" ALTER COLUMN "role" SET DEFAULT 'MEMBER';
DROP TYPE "group_role_old";

CREATE UNIQUE INDEX "memberships_one_owner_per_group_idx"
    ON "memberships"("group_id") WHERE "role" = 'OWNER';

COMMIT;
