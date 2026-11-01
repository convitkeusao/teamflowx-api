CREATE TYPE "group_role" AS ENUM ('OWNER', 'ADMIN', 'MEMBER');

CREATE TABLE "groups" (
    "id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "groups_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "memberships" (
    "id" UUID NOT NULL,
    "group_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "group_role" NOT NULL DEFAULT 'MEMBER',
    "joined_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "memberships_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "group_invitations" (
    "id" UUID NOT NULL,
    "group_id" UUID NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "invited_by_id" UUID NOT NULL,
    "token_hash" VARCHAR(64) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "accepted_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "group_invitations_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "memberships_group_id_user_id_key"
    ON "memberships"("group_id", "user_id");
CREATE INDEX "memberships_user_id_idx" ON "memberships"("user_id");
CREATE INDEX "memberships_group_id_role_idx" ON "memberships"("group_id", "role");
CREATE UNIQUE INDEX "memberships_one_owner_per_group_idx"
    ON "memberships"("group_id") WHERE "role" = 'OWNER';

CREATE UNIQUE INDEX "group_invitations_token_hash_key"
    ON "group_invitations"("token_hash");
CREATE UNIQUE INDEX "group_invitations_group_id_email_key"
    ON "group_invitations"("group_id", "email");
CREATE INDEX "group_invitations_email_expires_at_idx"
    ON "group_invitations"("email", "expires_at");
CREATE INDEX "group_invitations_expires_at_idx"
    ON "group_invitations"("expires_at");

ALTER TABLE "memberships"
    ADD CONSTRAINT "memberships_group_id_fkey"
    FOREIGN KEY ("group_id") REFERENCES "groups"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "memberships"
    ADD CONSTRAINT "memberships_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "group_invitations"
    ADD CONSTRAINT "group_invitations_group_id_fkey"
    FOREIGN KEY ("group_id") REFERENCES "groups"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "group_invitations"
    ADD CONSTRAINT "group_invitations_invited_by_id_fkey"
    FOREIGN KEY ("invited_by_id") REFERENCES "users"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
