ALTER TABLE "groups"
  ADD COLUMN "github_installation_id" VARCHAR(20),
  ADD COLUMN "github_repository_id" VARCHAR(20),
  ADD COLUMN "github_repository_name" VARCHAR(160);
