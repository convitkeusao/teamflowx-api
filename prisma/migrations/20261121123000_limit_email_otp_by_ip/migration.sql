ALTER TABLE "email_otps" ADD COLUMN "request_ip_hash" TEXT;

CREATE INDEX "email_otps_request_ip_hash_created_at_idx"
  ON "email_otps"("request_ip_hash", "created_at");
