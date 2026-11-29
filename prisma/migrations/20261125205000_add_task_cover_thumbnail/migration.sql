ALTER TABLE "tasks" ADD COLUMN "cover_thumbnail" TEXT;
UPDATE "tasks" SET "cover_thumbnail" = "cover" WHERE "cover" IS NOT NULL;
