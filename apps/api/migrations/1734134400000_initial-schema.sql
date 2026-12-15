-- Up Migration

CREATE EXTENSION IF NOT EXISTS citext;

-- Papéis sem login: quem faz o deploy define a senha e o LOGIN (ver runbook de implantação).
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'lembra_app') THEN
    CREATE ROLE lembra_app NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'lembra_worker') THEN
    CREATE ROLE lembra_worker NOLOGIN;
  END IF;
END
$$;

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email citext NOT NULL UNIQUE,
  password_hash text NOT NULL,
  data_key_enc bytea NOT NULL,
  timezone text NOT NULL DEFAULT 'America/Sao_Paulo',
  failed_attempts integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE refresh_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  family_id uuid NOT NULL,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  replaced_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX refresh_tokens_family_idx ON refresh_tokens (family_id);

CREATE TABLE reminders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  series_id uuid NOT NULL DEFAULT gen_random_uuid(),
  title_enc bytea NOT NULL,
  note_enc bytea,
  due_at timestamptz NOT NULL,
  timezone text NOT NULL,
  recurrence jsonb,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'sent', 'done', 'failed', 'cancelled')),
  notify_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  sent_at timestamptz,
  failure_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX reminders_due_idx ON reminders (notify_at) WHERE status = 'pending';
CREATE INDEX reminders_user_idx ON reminders (user_id, status, due_at);

CREATE TABLE push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX push_subscriptions_user_idx ON push_subscriptions (user_id);

CREATE TABLE audit_log (
  id bigserial PRIMARY KEY,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  event text NOT NULL,
  ip text,
  meta jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Privilégios mínimos por papel.
GRANT USAGE ON SCHEMA public TO lembra_app, lembra_worker;

GRANT SELECT, INSERT, UPDATE ON users TO lembra_app;
GRANT SELECT ON users TO lembra_worker;

GRANT SELECT, INSERT, UPDATE, DELETE ON refresh_tokens TO lembra_app;

GRANT SELECT, INSERT, UPDATE, DELETE ON reminders TO lembra_app;
GRANT SELECT, INSERT, UPDATE ON reminders TO lembra_worker;

GRANT SELECT, INSERT, UPDATE, DELETE ON push_subscriptions TO lembra_app;
GRANT SELECT, DELETE ON push_subscriptions TO lembra_worker;

GRANT INSERT ON audit_log TO lembra_app, lembra_worker;
GRANT USAGE ON SEQUENCE audit_log_id_seq TO lembra_app, lembra_worker;

-- Row Level Security: o usuário vem de set_config('app.user_id', ..., true) em cada transação.
-- refresh_tokens fica de fora de propósito: é consultada pelo hash de um segredo de 256 bits,
-- antes de o usuário ser conhecido.
ALTER TABLE reminders ENABLE ROW LEVEL SECURITY;
ALTER TABLE reminders FORCE ROW LEVEL SECURITY;
CREATE POLICY reminders_owner ON reminders TO lembra_app
  USING (user_id = NULLIF(current_setting('app.user_id', true), '')::uuid)
  WITH CHECK (user_id = NULLIF(current_setting('app.user_id', true), '')::uuid);
CREATE POLICY reminders_worker ON reminders TO lembra_worker
  USING (true) WITH CHECK (true);

ALTER TABLE push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE push_subscriptions FORCE ROW LEVEL SECURITY;
CREATE POLICY push_subscriptions_owner ON push_subscriptions TO lembra_app
  USING (user_id = NULLIF(current_setting('app.user_id', true), '')::uuid)
  WITH CHECK (user_id = NULLIF(current_setting('app.user_id', true), '')::uuid);
CREATE POLICY push_subscriptions_worker ON push_subscriptions TO lembra_worker
  USING (true) WITH CHECK (true);

-- Down Migration

DROP TABLE IF EXISTS audit_log;
DROP TABLE IF EXISTS push_subscriptions;
DROP TABLE IF EXISTS reminders;
DROP TABLE IF EXISTS refresh_tokens;
DROP TABLE IF EXISTS users;
