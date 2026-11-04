ALTER TABLE "users"
    ADD COLUMN "username" TEXT,
    ADD COLUMN "bio" VARCHAR(280),
    ADD COLUMN "website" TEXT,
    ADD COLUMN "is_public" BOOLEAN NOT NULL DEFAULT false;

CREATE UNIQUE INDEX "users_username_key" ON "users"("username");
