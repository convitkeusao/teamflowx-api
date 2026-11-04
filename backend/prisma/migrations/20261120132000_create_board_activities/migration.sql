CREATE TYPE "activity_action" AS ENUM (
    'TASK_CREATED',
    'TASK_UPDATED',
    'TASK_MOVED',
    'TASK_REORDERED',
    'TASK_ASSIGNED',
    'TASK_DELETED',
    'COLUMN_CREATED',
    'COLUMN_UPDATED',
    'COLUMN_DELETED',
    'COLUMN_REORDERED',
    'LABEL_CREATED',
    'LABEL_UPDATED',
    'LABEL_DELETED',
    'LABEL_ADDED',
    'LABEL_REMOVED',
    'CHECKLIST_ITEM_CREATED',
    'CHECKLIST_ITEM_UPDATED',
    'CHECKLIST_ITEM_COMPLETED',
    'CHECKLIST_ITEM_DELETED',
    'CHECKLIST_REORDERED',
    'COMMENT_CREATED',
    'COMMENT_DELETED'
);

CREATE TABLE "board_activities" (
    "id" UUID NOT NULL,
    "board_id" UUID NOT NULL,
    "actor_id" UUID NOT NULL,
    "task_id" UUID,
    "action" "activity_action" NOT NULL,
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "board_activities_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "board_activities_board_id_idx"
    ON "board_activities"("board_id");
CREATE INDEX "board_activities_task_id_idx"
    ON "board_activities"("task_id");
CREATE INDEX "board_activities_actor_id_idx"
    ON "board_activities"("actor_id");
CREATE INDEX "board_activities_created_at_idx"
    ON "board_activities"("created_at");
CREATE INDEX "board_activities_board_id_created_at_idx"
    ON "board_activities"("board_id", "created_at");

ALTER TABLE "board_activities"
    ADD CONSTRAINT "board_activities_board_id_fkey"
    FOREIGN KEY ("board_id") REFERENCES "boards"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "board_activities"
    ADD CONSTRAINT "board_activities_actor_id_fkey"
    FOREIGN KEY ("actor_id") REFERENCES "users"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "board_activities"
    ADD CONSTRAINT "board_activities_task_id_fkey"
    FOREIGN KEY ("task_id") REFERENCES "tasks"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
