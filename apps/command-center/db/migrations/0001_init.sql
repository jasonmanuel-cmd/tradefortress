-- ============================================================
-- TRADE FORTRESS: PLAIN POSTGRES SCHEMA (Neon or any Postgres 14+)
-- Replaces supabase/migrations/*. Built from those files in order, with the
-- Supabase-only parts removed:
--   * no auth.users table: sign-in lives in the Better Auth tables below
--   * no row-level-security policies on auth.uid(): the browser never talks
--     to the database; every query runs in a server route that has already
--     checked who is signed in and scopes by client_id
-- Run with: npm run db:migrate   (needs DATABASE_URL)
-- ============================================================

-- ---------- Sign-in (Better Auth core tables) ----------
CREATE TABLE IF NOT EXISTS "user" (
  id              TEXT PRIMARY KEY,
  name            TEXT NOT NULL,
  email           TEXT NOT NULL UNIQUE,
  "emailVerified" BOOLEAN NOT NULL DEFAULT false,
  image           TEXT,
  "createdAt"     TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updatedAt"     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "session" (
  id           TEXT PRIMARY KEY,
  "expiresAt"  TIMESTAMPTZ NOT NULL,
  token        TEXT NOT NULL UNIQUE,
  "createdAt"  TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updatedAt"  TIMESTAMPTZ NOT NULL DEFAULT now(),
  "ipAddress"  TEXT,
  "userAgent"  TEXT,
  "userId"     TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_session_user ON "session"("userId");

CREATE TABLE IF NOT EXISTS "account" (
  id                       TEXT PRIMARY KEY,
  "accountId"              TEXT NOT NULL,
  "providerId"             TEXT NOT NULL,
  "userId"                 TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  "accessToken"            TEXT,
  "refreshToken"           TEXT,
  "idToken"                TEXT,
  "accessTokenExpiresAt"   TIMESTAMPTZ,
  "refreshTokenExpiresAt"  TIMESTAMPTZ,
  scope                    TEXT,
  password                 TEXT,
  "createdAt"              TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updatedAt"              TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_account_user ON "account"("userId");

CREATE TABLE IF NOT EXISTS "verification" (
  id           TEXT PRIMARY KEY,
  identifier   TEXT NOT NULL,
  value        TEXT NOT NULL,
  "expiresAt"  TIMESTAMPTZ NOT NULL,
  "createdAt"  TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updatedAt"  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_verification_identifier ON "verification"(identifier);

-- ---------- Businesses (clients.id = the owner's "user".id as a uuid) ----------
CREATE TABLE IF NOT EXISTS clients (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_name          VARCHAR(255) NOT NULL,
  owner_name             VARCHAR(255),
  email                  VARCHAR(255) UNIQUE NOT NULL,
  created_at             TIMESTAMPTZ DEFAULT now(),
  status                 VARCHAR(50) DEFAULT 'active',
  role                   TEXT NOT NULL DEFAULT 'client',
  plan_tier              TEXT NOT NULL DEFAULT 'operator',
  monthly_fee            NUMERIC(10,2) NOT NULL DEFAULT 39.00,
  payment_status         TEXT NOT NULL DEFAULT 'unpaid',
  last_login_at          TIMESTAMPTZ,
  username               TEXT CONSTRAINT clients_username_format CHECK (username IS NULL OR username ~ '^[a-z0-9_]{3,32}$'),
  trial_ends_at          TIMESTAMPTZ,
  phone                  TEXT,
  trade                  TEXT,
  source                 TEXT DEFAULT 'provisioned',
  stripe_customer_id     TEXT,
  stripe_subscription_id TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS clients_username_lower_unique ON clients (lower(username)) WHERE username IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_clients_role ON clients(role);
CREATE INDEX IF NOT EXISTS idx_clients_payment_status ON clients(payment_status);
CREATE INDEX IF NOT EXISTS idx_clients_status ON clients(status);
CREATE INDEX IF NOT EXISTS idx_clients_trial_ends ON clients(trial_ends_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_clients_stripe_customer ON clients(stripe_customer_id) WHERE stripe_customer_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_clients_stripe_subscription ON clients(stripe_subscription_id) WHERE stripe_subscription_id IS NOT NULL;

-- ---------- LeadShield app sync ----------
CREATE TABLE IF NOT EXISTS customer_sync_tokens (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  sync_token   TEXT NOT NULL UNIQUE,
  tier         TEXT NOT NULL CHECK (tier IN ('pro', 'operator', 'voice', 'team', 'master')),
  device_id    TEXT,
  created_at   TIMESTAMP NOT NULL DEFAULT now(),
  updated_at   TIMESTAMP NOT NULL DEFAULT now(),
  expires_at   TIMESTAMP,
  is_active    BOOLEAN NOT NULL DEFAULT true,
  last_used_at TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_customer_sync_tokens_user_id ON customer_sync_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_customer_sync_tokens_active ON customer_sync_tokens(is_active) WHERE is_active = true;
CREATE UNIQUE INDEX IF NOT EXISTS unique_user_active_token ON customer_sync_tokens(user_id) WHERE is_active = true;

-- ---------- Missed-call text-back ----------
CREATE TABLE IF NOT EXISTS telephony_config (
  id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id                UUID REFERENCES clients(id) ON DELETE CASCADE,
  provisioned_phone_number VARCHAR(50) UNIQUE NOT NULL,
  forwarding_phone_number  VARCHAR(50) NOT NULL,
  carrier_sid              VARCHAR(255),
  is_active                BOOLEAN DEFAULT true,
  updated_at               TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_telephony_config_phone ON telephony_config(provisioned_phone_number) WHERE is_active = true;
CREATE INDEX IF NOT EXISTS idx_telephony_config_client ON telephony_config(client_id);

CREATE TABLE IF NOT EXISTS text_templates (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id     UUID REFERENCES clients(id) ON DELETE CASCADE,
  trigger_event VARCHAR(100) DEFAULT 'no-answer',
  sms_body      TEXT NOT NULL,
  updated_at    TIMESTAMPTZ DEFAULT now(),
  CONSTRAINT unique_client_event UNIQUE (client_id, trigger_event)
);
CREATE INDEX IF NOT EXISTS idx_text_templates_client ON text_templates(client_id, trigger_event);

CREATE TABLE IF NOT EXISTS lead_logs (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id       UUID REFERENCES clients(id) ON DELETE CASCADE,
  customer_phone  VARCHAR(50) NOT NULL,
  call_status     VARCHAR(50) NOT NULL,
  sms_sent_status VARCHAR(50) DEFAULT 'pending',
  "timestamp"     TIMESTAMPTZ DEFAULT now(),
  status          VARCHAR(50) DEFAULT 'new',
  contact_name    VARCHAR(255),
  notes           TEXT,
  called_back_at  TIMESTAMPTZ,
  updated_at      TIMESTAMPTZ DEFAULT now(),
  telnyx_event_id TEXT
);
CREATE INDEX IF NOT EXISTS idx_lead_logs_client ON lead_logs(client_id);
CREATE INDEX IF NOT EXISTS idx_lead_logs_timestamp ON lead_logs("timestamp");
CREATE UNIQUE INDEX IF NOT EXISTS idx_lead_logs_telnyx_event ON lead_logs(telnyx_event_id) WHERE telnyx_event_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_lead_logs_client_phone_time ON lead_logs(client_id, customer_phone, "timestamp" DESC);

-- ---------- Billing ----------
CREATE TABLE IF NOT EXISTS client_payments (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id      UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  amount         NUMERIC(10,2) NOT NULL,
  status         TEXT NOT NULL DEFAULT 'unpaid',
  due_date       DATE NOT NULL,
  paid_at        TIMESTAMPTZ,
  payment_method TEXT,
  notes          TEXT,
  period_start   DATE NOT NULL,
  period_end     DATE NOT NULL,
  created_at     TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_client_payments_client ON client_payments(client_id);
CREATE INDEX IF NOT EXISTS idx_client_payments_status ON client_payments(status);

CREATE TABLE IF NOT EXISTS billing_events (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id     TEXT UNIQUE NOT NULL,
  event_type   TEXT NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS activity_log (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id  UUID REFERENCES clients(id) ON DELETE SET NULL,
  action     TEXT NOT NULL,
  details    JSONB,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_activity_log_client ON activity_log(client_id);
CREATE INDEX IF NOT EXISTS idx_activity_log_created ON activity_log(created_at);

-- ---------- Trade operations ----------
CREATE TABLE IF NOT EXISTS trade_customers (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id  UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  name       TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 255),
  phone      TEXT,
  notes      TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_trade_customers_client_updated ON trade_customers(client_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS trade_jobs (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id   UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  customer_id UUID REFERENCES trade_customers(id) ON DELETE SET NULL,
  title       TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 255),
  status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'scheduled', 'in_progress', 'complete', 'cancelled')),
  due_date    DATE,
  notes       TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_trade_jobs_client_status_updated ON trade_jobs(client_id, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_trade_jobs_client_customer ON trade_jobs(client_id, customer_id);

CREATE TABLE IF NOT EXISTS trade_job_items (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id   UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  job_id      UUID REFERENCES trade_jobs(id) ON DELETE CASCADE,
  customer_id UUID REFERENCES trade_customers(id) ON DELETE SET NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('permit', 'document', 'proposal', 'material')),
  title       TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 255),
  status      TEXT NOT NULL DEFAULT 'open',
  due_date    DATE,
  amount      NUMERIC(12,2) CHECK (amount IS NULL OR amount >= 0),
  quantity    NUMERIC(12,2) CHECK (quantity IS NULL OR quantity >= 0),
  unit        TEXT,
  notes       TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_trade_job_items_client_kind_updated ON trade_job_items(client_id, kind, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_trade_job_items_client_job ON trade_job_items(client_id, job_id);

-- ---------- Orchestrator ----------
CREATE TABLE IF NOT EXISTS client_modules (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id  UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  module     TEXT NOT NULL CHECK (module IN ('core', 'lead_engine', 'construction_collections', 'grants')),
  enabled    BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (client_id, module)
);
CREATE INDEX IF NOT EXISTS idx_client_modules_client ON client_modules(client_id);

CREATE TABLE IF NOT EXISTS orchestrator_checks (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id   UUID REFERENCES clients(id) ON DELETE CASCADE,
  system      TEXT NOT NULL CHECK (system IN ('command_center', 'telephony', 'lead_engine', 'construction_collections', 'grants')),
  status      TEXT NOT NULL CHECK (status IN ('healthy', 'degraded', 'action_required')),
  response_ms INTEGER,
  detail      TEXT,
  checked_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_orchestrator_checks_client_time ON orchestrator_checks(client_id, checked_at DESC);

-- ---------- Trial expiry (called by /api/cron/trial-expiry) ----------
CREATE OR REPLACE FUNCTION expire_finished_trials()
RETURNS integer
LANGUAGE plpgsql
AS $$
DECLARE
  changed integer;
BEGIN
  UPDATE clients
     SET status = 'suspended'
   WHERE status = 'trialing'
     AND trial_ends_at IS NOT NULL
     AND trial_ends_at < now() - interval '3 days'
     AND payment_status <> 'paid';
  GET DIAGNOSTICS changed = ROW_COUNT;
  RETURN changed;
END;
$$;
