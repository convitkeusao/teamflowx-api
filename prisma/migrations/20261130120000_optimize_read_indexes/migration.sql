BEGIN;

CREATE EXTENSION IF NOT EXISTS "pg_trgm";

CREATE INDEX "boards_group_id_created_at_idx"
  ON "boards" ("group_id", "created_at" DESC);

CREATE INDEX "tasks_column_archive_position_idx"
  ON "tasks" ("column_id", "archived_at", "position", "id");

CREATE INDEX "tasks_assignee_archive_completion_due_idx"
  ON "tasks" ("assignee_id", "archived_at", "is_completed", "due_date", "id");

CREATE INDEX "tasks_title_trgm_idx"
  ON "tasks" USING GIN ("title" gin_trgm_ops);

CREATE INDEX "board_activities_board_created_id_idx"
  ON "board_activities" ("board_id", "created_at" DESC, "id" DESC);

CREATE INDEX "board_activities_task_created_id_idx"
  ON "board_activities" ("task_id", "created_at" DESC, "id" DESC);

DROP INDEX "boards_group_id_idx";
DROP INDEX "tasks_column_id_archived_at_idx";
DROP INDEX "tasks_assignee_id_idx";
DROP INDEX "board_activities_board_id_idx";
DROP INDEX "board_activities_board_id_created_at_idx";
DROP INDEX "board_activities_task_id_idx";

COMMIT;
