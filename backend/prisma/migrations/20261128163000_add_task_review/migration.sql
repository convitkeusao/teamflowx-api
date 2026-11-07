ALTER TABLE "groups" ADD COLUMN "require_task_review" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "tasks" ADD COLUMN "review_pending" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_review_pending_incomplete"
    CHECK (NOT ("review_pending" AND "is_completed"));
