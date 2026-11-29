ALTER TABLE "user_security"
  ADD COLUMN "totp_pending_expires_at" TIMESTAMPTZ(3),
  ADD COLUMN "mfa_pending_id" UUID;
