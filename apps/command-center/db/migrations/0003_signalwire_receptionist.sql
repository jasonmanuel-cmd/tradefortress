-- SignalWire voice/SMS and opt-in AI receptionist. Existing numbers remain off.
ALTER TABLE telephony_config
  ADD COLUMN IF NOT EXISTS receptionist_mode TEXT NOT NULL DEFAULT 'off'
  CHECK (receptionist_mode IN ('off', 'first', 'after_miss'));

ALTER TABLE lead_logs
  ADD COLUMN IF NOT EXISTS ai_handled BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ai_details JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS receptionist_calls (
  call_id TEXT PRIMARY KEY,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  tracking_number TEXT NOT NULL,
  caller_phone TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('off', 'first', 'after_miss')),
  owner_attempted BOOLEAN NOT NULL DEFAULT false,
  owner_answered BOOLEAN NOT NULL DEFAULT false,
  transfer_requested BOOLEAN NOT NULL DEFAULT false,
  ai_started BOOLEAN NOT NULL DEFAULT false,
  ai_finished BOOLEAN NOT NULL DEFAULT false,
  missed BOOLEAN NOT NULL DEFAULT false,
  cause TEXT,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  sms_status TEXT NOT NULL DEFAULT 'pending',
  sms_claimed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_receptionist_calls_client_phone ON receptionist_calls(client_id, caller_phone, created_at DESC);

CREATE TABLE IF NOT EXISTS sms_opt_outs (
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  phone TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (client_id, phone)
);
