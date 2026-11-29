CREATE TABLE "group_tags" (
    "id" UUID NOT NULL,
    "group_id" UUID NOT NULL,
    "name" VARCHAR(40) NOT NULL,
    "normalized_name" VARCHAR(40) NOT NULL,
    "color" VARCHAR(7) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "group_tags_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "group_membership_tags" (
    "group_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "tag_id" UUID NOT NULL,

    CONSTRAINT "group_membership_tags_pkey"
        PRIMARY KEY ("membership_id", "tag_id")
);

CREATE UNIQUE INDEX "group_tags_group_id_normalized_name_key"
    ON "group_tags"("group_id", "normalized_name");
CREATE UNIQUE INDEX "group_tags_group_id_id_key"
    ON "group_tags"("group_id", "id");
CREATE INDEX "group_tags_group_id_idx" ON "group_tags"("group_id");
CREATE UNIQUE INDEX "memberships_group_id_id_key"
    ON "memberships"("group_id", "id");
CREATE INDEX "group_membership_tags_group_id_membership_id_idx"
    ON "group_membership_tags"("group_id", "membership_id");
CREATE INDEX "group_membership_tags_group_id_tag_id_idx"
    ON "group_membership_tags"("group_id", "tag_id");

ALTER TABLE "group_tags"
    ADD CONSTRAINT "group_tags_group_id_fkey"
    FOREIGN KEY ("group_id") REFERENCES "groups"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "group_tags"
    ADD CONSTRAINT "group_tags_color_check"
    CHECK ("color" ~ '^#[0-9A-Fa-f]{6}$');
ALTER TABLE "group_membership_tags"
    ADD CONSTRAINT "group_membership_tags_group_membership_fkey"
    FOREIGN KEY ("group_id", "membership_id")
    REFERENCES "memberships"("group_id", "id")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "group_membership_tags"
    ADD CONSTRAINT "group_membership_tags_group_tag_fkey"
    FOREIGN KEY ("group_id", "tag_id")
    REFERENCES "group_tags"("group_id", "id")
    ON DELETE CASCADE ON UPDATE CASCADE;

DO $$
BEGIN
    IF to_regclass('public.membership_tags') IS NOT NULL THEN
        INSERT INTO "group_tags" (
            "id", "group_id", "name", "normalized_name", "color", "created_at"
        )
        SELECT
            gen_random_uuid(),
            memberships."group_id",
            MIN(membership_tags."name"),
            membership_tags."normalized_name",
            '#64748B',
            MIN(membership_tags."created_at")
        FROM "membership_tags" AS membership_tags
        JOIN "memberships" AS memberships
            ON memberships."id" = membership_tags."membership_id"
        GROUP BY memberships."group_id", membership_tags."normalized_name"
        ON CONFLICT ("group_id", "normalized_name") DO NOTHING;

        INSERT INTO "group_membership_tags" ("group_id", "membership_id", "tag_id")
        SELECT
            memberships."group_id",
            membership_tags."membership_id",
            group_tags."id"
        FROM "membership_tags" AS membership_tags
        JOIN "memberships" AS memberships
            ON memberships."id" = membership_tags."membership_id"
        JOIN "group_tags" AS group_tags
            ON group_tags."group_id" = memberships."group_id"
            AND group_tags."normalized_name" = membership_tags."normalized_name"
        ON CONFLICT ("membership_id", "tag_id") DO NOTHING;

        DROP TABLE "membership_tags";
    END IF;
END $$;
