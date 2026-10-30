CREATE TABLE "columns" (
    "id" UUID NOT NULL,
    "board_id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "position" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "columns_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "columns_board_id_position_idx"
    ON "columns"("board_id", "position");

ALTER TABLE "columns"
    ADD CONSTRAINT "columns_board_id_fkey"
    FOREIGN KEY ("board_id") REFERENCES "boards"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
