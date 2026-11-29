ALTER TABLE "group_invitations"
  ADD COLUMN "github_username" VARCHAR(39),
  ADD COLUMN "github_permission" VARCHAR(4),
  ADD COLUMN "github_status" VARCHAR(20),
  ADD COLUMN "github_error" VARCHAR(300);
