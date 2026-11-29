ALTER TABLE "email_otps"
  ADD COLUMN "deletion_session_id" UUID,
  ADD CONSTRAINT "email_otps_deletion_session_id_fkey"
    FOREIGN KEY ("deletion_session_id") REFERENCES "auth_sessions"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

CREATE INDEX "email_otps_deletion_session_id_created_at_idx"
  ON "email_otps"("deletion_session_id", "created_at");
