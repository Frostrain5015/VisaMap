ALTER TABLE vm_reminder_day DROP CONSTRAINT IF EXISTS vm_reminder_day_days_check;
ALTER TABLE vm_reminder_day ADD CONSTRAINT vm_reminder_day_days_check CHECK (days >= 0 AND days <= 365);
