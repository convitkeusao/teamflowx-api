ALTER TABLE "users"
    DROP COLUMN IF EXISTS "bio",
    DROP COLUMN IF EXISTS "website",
    DROP COLUMN IF EXISTS "is_public";
