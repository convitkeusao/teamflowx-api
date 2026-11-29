CREATE TABLE "mail_outbox" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "kind" TEXT NOT NULL,
    "reference" UUID NOT NULL,
    "context" TEXT,
    "secret" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "next_enqueue_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(3),
    "outcome" TEXT
);
CREATE INDEX "mail_outbox_finished_at_next_enqueue_at_idx"
    ON "mail_outbox" ("finished_at", "next_enqueue_at");

CREATE TABLE "mail_schedule_locks" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "owner" TEXT NOT NULL,
    "fencing_token" INTEGER NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL
);

CREATE TABLE "mail_digest_runs" ("day" TEXT NOT NULL PRIMARY KEY);
