-- Auth tables that already existed before the first migration in this repository.
-- Use this script only on a new, empty local development database.
CREATE TYPE "AuthProvider" AS ENUM ('EMAIL', 'GITHUB', 'GOOGLE');

CREATE TABLE users (
  id uuid PRIMARY KEY,
  email text NOT NULL UNIQUE,
  full_name text NOT NULL,
  avatar_url text,
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  updated_at timestamptz(3) NOT NULL
);

CREATE TABLE auth_identities (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE ON UPDATE CASCADE,
  provider "AuthProvider" NOT NULL,
  provider_account_id text NOT NULL,
  email text,
  email_verified_at timestamptz(3),
  username text,
  profile jsonb,
  access_token_enc text,
  refresh_token_enc text,
  last_login_at timestamptz(3),
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  updated_at timestamptz(3) NOT NULL,
  UNIQUE (provider, provider_account_id),
  UNIQUE (user_id, provider)
);
CREATE INDEX auth_identities_provider_username_idx ON auth_identities (provider, username);

CREATE TABLE email_otps (
  id uuid PRIMARY KEY,
  email text NOT NULL,
  code_hash text NOT NULL,
  code_encrypted text,
  attempts integer NOT NULL DEFAULT 0,
  delivery_attempts integer NOT NULL DEFAULT 0,
  delivery_last_attempt_at timestamptz(3),
  delivery_next_attempt_at timestamptz(3),
  expires_at timestamptz(3) NOT NULL,
  consumed_at timestamptz(3),
  revoked_at timestamptz(3),
  sent_at timestamptz(3),
  created_at timestamptz(3) NOT NULL DEFAULT now()
);
CREATE INDEX email_otps_email_created_at_idx ON email_otps (email, created_at);
CREATE INDEX email_otps_expires_at_idx ON email_otps (expires_at);

CREATE TABLE user_security (
  user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE ON UPDATE CASCADE,
  totp_secret_enc text,
  totp_pending_secret_enc text,
  totp_enabled_at timestamptz(3),
  totp_last_used_step integer,
  totp_failed_attempts integer NOT NULL DEFAULT 0,
  totp_locked_until timestamptz(3),
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  updated_at timestamptz(3) NOT NULL
);

CREATE TABLE user_recovery_codes (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE ON UPDATE CASCADE,
  code_hash text NOT NULL,
  used_at timestamptz(3),
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  UNIQUE (user_id, code_hash)
);

CREATE TABLE auth_sessions (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE ON UPDATE CASCADE,
  token_hash text NOT NULL UNIQUE,
  replaced_by_session_id uuid,
  expires_at timestamptz(3) NOT NULL,
  revoked_at timestamptz(3),
  last_used_at timestamptz(3),
  created_at timestamptz(3) NOT NULL DEFAULT now()
);
CREATE INDEX auth_sessions_user_id_idx ON auth_sessions (user_id);
CREATE INDEX auth_sessions_user_id_revoked_at_idx ON auth_sessions (user_id, revoked_at);
CREATE INDEX auth_sessions_expires_at_idx ON auth_sessions (expires_at);
