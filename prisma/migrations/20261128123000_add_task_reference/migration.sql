BEGIN;

ALTER TABLE "tasks" ADD COLUMN "task_number" INTEGER;
CREATE SEQUENCE "tasks_task_number_seq" AS INTEGER OWNED BY "tasks"."task_number";

WITH numbered AS (
  SELECT "id", row_number() OVER (ORDER BY "created_at", "id") AS number
  FROM "tasks"
)
UPDATE "tasks"
SET "task_number" = numbered.number
FROM numbered
WHERE "tasks"."id" = numbered."id";

SELECT setval('tasks_task_number_seq', COALESCE(MAX("task_number"), 1), COUNT(*) > 0)
FROM "tasks";

ALTER TABLE "tasks"
  ALTER COLUMN "task_number" SET DEFAULT nextval('tasks_task_number_seq'),
  ALTER COLUMN "task_number" SET NOT NULL;
CREATE UNIQUE INDEX "tasks_task_number_key" ON "tasks"("task_number");

COMMIT;
