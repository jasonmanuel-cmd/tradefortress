-- ============================================================
-- MISSED-CALL TEXT-BACK: ONE TEXT PER MISSED CALL
-- Run after 20261019_add_trial_signup_and_billing.sql
-- ============================================================

-- Telnyx retries a webhook that does not get a 2xx answer. Storing the
-- event id with a unique index lets /api/webhook/missed-call record each
-- missed call once and never text the caller twice for the same call.
ALTER TABLE public.lead_logs
  ADD COLUMN IF NOT EXISTS telnyx_event_id TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_lead_logs_telnyx_event
  ON public.lead_logs(telnyx_event_id)
  WHERE telnyx_event_id IS NOT NULL;

-- The webhook checks whether this caller was already texted recently.
CREATE INDEX IF NOT EXISTS idx_lead_logs_client_phone_time
  ON public.lead_logs(client_id, customer_phone, "timestamp" DESC);
