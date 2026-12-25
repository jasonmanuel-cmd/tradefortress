-- Emails the owner when a lead is urgent or ready to call back.
-- Adds only; nothing existing is changed or removed.

ALTER TABLE clients ADD COLUMN IF NOT EXISTS lead_alerts BOOLEAN NOT NULL DEFAULT true;

-- One row per alert. The key is what keeps an owner from being told twice.
CREATE TABLE IF NOT EXISTS owner_alerts (
  lead_id    UUID NOT NULL REFERENCES lead_logs(id) ON DELETE CASCADE,
  client_id  UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (kind IN ('urgent', 'ready')),
  status     TEXT NOT NULL DEFAULT 'sending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (lead_id, kind)
);
CREATE INDEX IF NOT EXISTS idx_owner_alerts_client ON owner_alerts(client_id, created_at DESC);
