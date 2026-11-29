BEGIN;

ALTER TABLE "tasks"
  ADD COLUMN "archived_at" TIMESTAMPTZ(3),
  ADD COLUMN "is_blocked" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX "tasks_column_id_archived_at_idx" ON "tasks"("column_id", "archived_at");

ALTER TYPE "activity_action" ADD VALUE 'TASK_ARCHIVED';
ALTER TYPE "activity_action" ADD VALUE 'TASK_RESTORED';

COMMIT;
