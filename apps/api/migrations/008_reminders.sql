ALTER TABLE vm_account ADD COLUMN IF NOT EXISTS reminder_email text;
ALTER TABLE vm_travel_history ADD COLUMN IF NOT EXISTS source text CHECK (source IS NULL OR source = 'trip-planner');
CREATE TABLE vm_reminder_sent (
  account_id uuid NOT NULL REFERENCES vm_account(id) ON DELETE CASCADE,
  event_key text NOT NULL,
  kind text NOT NULL CHECK(kind IN ('passport-expiry','trip-upcoming')),
  recipient text NOT NULL,
  subject text NOT NULL,
  transport text NOT NULL,
  provider_id text,
  sent_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(account_id,event_key)
);
CREATE INDEX vm_reminder_sent_account_sent ON vm_reminder_sent(account_id,sent_at DESC);
CREATE TABLE vm_reminder_delivery_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES vm_account(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK(kind IN ('digest','test')),
  recipient text NOT NULL,
  subject text NOT NULL,
  transport text NOT NULL,
  provider_id text,
  status text NOT NULL CHECK(status IN ('sent','failed')),
  event_keys text[] NOT NULL DEFAULT '{}',
  error text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX vm_reminder_delivery_account_created ON vm_reminder_delivery_log(account_id,created_at DESC);
