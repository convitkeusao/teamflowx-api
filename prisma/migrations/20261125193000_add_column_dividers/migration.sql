CREATE TABLE "column_dividers" (
    "id" UUID NOT NULL,
    "column_id" UUID NOT NULL,
    "after_task_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "column_dividers_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "column_dividers_column_id_after_task_id_created_at_idx"
    ON "column_dividers"("column_id", "after_task_id", "created_at");

ALTER TABLE "column_dividers"
    ADD CONSTRAINT "column_dividers_column_id_fkey"
    FOREIGN KEY ("column_id") REFERENCES "columns"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "column_dividers"
    ADD CONSTRAINT "column_dividers_after_task_id_fkey"
    FOREIGN KEY ("after_task_id") REFERENCES "tasks"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
