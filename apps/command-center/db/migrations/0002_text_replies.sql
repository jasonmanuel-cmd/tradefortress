-- Customer text replies and the optional follow-up questions.
-- Adds only; nothing existing is changed or removed.

ALTER TABLE telephony_config ADD COLUMN IF NOT EXISTS ask_questions BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS text_conversations (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id       UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  lead_id         UUID UNIQUE REFERENCES lead_logs(id) ON DELETE CASCADE,
  tracking_number VARCHAR(50) NOT NULL,
  customer_phone  VARCHAR(50) NOT NULL,
  state           JSONB NOT NULL,
  version         INTEGER NOT NULL DEFAULT 0,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_text_conversations_pair ON text_conversations(tracking_number, customer_phone, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_text_conversations_client ON text_conversations(client_id);

CREATE TABLE IF NOT EXISTS text_messages (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES text_conversations(id) ON DELETE CASCADE,
  direction       TEXT NOT NULL CHECK (direction IN ('in', 'out')),
  body            TEXT NOT NULL,
  -- The carrier's message id. A repeated webhook hits this and is ignored.
  carrier_id      TEXT UNIQUE,
  sent_ok         BOOLEAN NOT NULL DEFAULT true,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_text_messages_conversation ON text_messages(conversation_id, created_at);
