CREATE TABLE "board_labels" (
    "id" UUID NOT NULL,
    "board_id" UUID NOT NULL,
    "name" VARCHAR(50) NOT NULL,
    "color" VARCHAR(7) NOT NULL DEFAULT '#64748B',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "board_labels_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "task_labels" (
    "task_id" UUID NOT NULL,
    "label_id" UUID NOT NULL,

    CONSTRAINT "task_labels_pkey" PRIMARY KEY ("task_id", "label_id")
);

CREATE UNIQUE INDEX "board_labels_board_id_name_key"
    ON "board_labels"("board_id", "name");
CREATE INDEX "board_labels_board_id_idx"
    ON "board_labels"("board_id");
CREATE INDEX "task_labels_label_id_idx"
    ON "task_labels"("label_id");

ALTER TABLE "board_labels"
    ADD CONSTRAINT "board_labels_color_check"
    CHECK ("color" ~ '^#[0-9A-Fa-f]{6}$');
ALTER TABLE "board_labels"
    ADD CONSTRAINT "board_labels_board_id_fkey"
    FOREIGN KEY ("board_id") REFERENCES "boards"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "task_labels"
    ADD CONSTRAINT "task_labels_task_id_fkey"
    FOREIGN KEY ("task_id") REFERENCES "tasks"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "task_labels"
    ADD CONSTRAINT "task_labels_label_id_fkey"
    FOREIGN KEY ("label_id") REFERENCES "board_labels"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
