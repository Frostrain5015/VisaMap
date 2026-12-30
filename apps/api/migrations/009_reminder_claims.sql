ALTER TABLE vm_reminder_sent ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'sent' CHECK(status IN ('claimed','sent'));
ALTER TABLE vm_reminder_sent ADD COLUMN IF NOT EXISTS claimed_at timestamptz;
