BEGIN;

ALTER TABLE "auth_sessions" ADD COLUMN "authenticated_at" TIMESTAMPTZ(3);

ALTER TABLE "boards"
  DROP CONSTRAINT "boards_created_by_fkey",
  ALTER COLUMN "created_by" DROP NOT NULL,
  ADD CONSTRAINT "boards_created_by_fkey"
    FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "tasks"
  DROP CONSTRAINT "tasks_created_by_fkey",
  ALTER COLUMN "created_by" DROP NOT NULL,
  ADD CONSTRAINT "tasks_created_by_fkey"
    FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "task_comments"
  DROP CONSTRAINT "task_comments_author_id_fkey",
  ALTER COLUMN "author_id" DROP NOT NULL,
  ADD CONSTRAINT "task_comments_author_id_fkey"
    FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "board_activities"
  DROP CONSTRAINT "board_activities_actor_id_fkey",
  ALTER COLUMN "actor_id" DROP NOT NULL,
  ADD CONSTRAINT "board_activities_actor_id_fkey"
    FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

COMMIT;
