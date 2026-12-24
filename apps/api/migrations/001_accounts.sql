CREATE TABLE vm_account (
  id uuid PRIMARY KEY,
  issuer text NOT NULL,
  subject text NOT NULL,
  display_name text NOT NULL,
  email text,
  UNIQUE (issuer, subject)
);
CREATE TABLE vm_session (
  token_hash text PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES vm_account(id) ON DELETE CASCADE,
  csrf_token text NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX vm_session_expiry ON vm_session(expires_at);
CREATE TABLE vm_oidc_transaction (
  state_hash text PRIMARY KEY,
  browser_hash text NOT NULL,
  verifier text NOT NULL,
  nonce text NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE TABLE vm_document_type (
  id text PRIMARY KEY,
  issuer text NOT NULL,
  display_name text NOT NULL
);
INSERT INTO vm_document_type VALUES
  ('ordinary','CN','中国护照'), ('hkmo','CN','港澳通行证');
CREATE TABLE vm_authorization_type (
  id text PRIMARY KEY,
  destination text NOT NULL,
  definition jsonb NOT NULL,
  UNIQUE (id,destination)
);
CREATE TABLE vm_archive (
  account_id uuid PRIMARY KEY REFERENCES vm_account(id) ON DELETE CASCADE,
  revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
  default_document_id text,
  include_visas boolean NOT NULL,
  trip_start date NOT NULL,
  trip_end date NOT NULL CHECK (trip_end >= trip_start),
  trip_purpose text NOT NULL CHECK (trip_purpose IN ('tourism','business','study','work','residence','family','transit','other')),
  reminders_enabled boolean NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE vm_travel_document (
  account_id uuid NOT NULL REFERENCES vm_archive(account_id) ON DELETE CASCADE,
  id text NOT NULL,
  type_id text NOT NULL REFERENCES vm_document_type(id),
  issuer text NOT NULL,
  identifier text NOT NULL DEFAULT '',
  birth_on date,
  expires_on date NOT NULL,
  ordinal integer NOT NULL,
  PRIMARY KEY (account_id,id)
);
CREATE UNIQUE INDEX vm_document_identifier ON vm_travel_document(account_id,issuer,lower(identifier)) WHERE identifier <> '';
ALTER TABLE vm_archive ADD CONSTRAINT vm_archive_default_document
  FOREIGN KEY (account_id,default_document_id) REFERENCES vm_travel_document(account_id,id)
  DEFERRABLE INITIALLY DEFERRED;
CREATE TABLE vm_authorization (
  account_id uuid NOT NULL,
  id text NOT NULL,
  document_id text NOT NULL,
  type_id text,
  destination text NOT NULL,
  legacy_name text NOT NULL,
  starts_on date,
  expires_on date NOT NULL CHECK (starts_on IS NULL OR expires_on >= starts_on),
  entries text NOT NULL CHECK (entries IN ('single','multiple','used')),
  purpose text NOT NULL,
  max_stay integer CHECK (max_stay > 0 AND max_stay <= 3650),
  notes text NOT NULL,
  is_demo boolean NOT NULL DEFAULT false,
  kind text,
  category text,
  entry_permission boolean,
  issuer text,
  schengen_countries text[],
  initial_entry_deadline date,
  first_entered_on date,
  ordinal integer NOT NULL,
  PRIMARY KEY (account_id,id),
  FOREIGN KEY (account_id,document_id) REFERENCES vm_travel_document(account_id,id) ON DELETE CASCADE,
  FOREIGN KEY (type_id,destination) REFERENCES vm_authorization_type(id,destination)
);
CREATE INDEX vm_authorization_destination ON vm_authorization(account_id,destination);
CREATE TABLE vm_reminder_day (
  account_id uuid NOT NULL REFERENCES vm_archive(account_id) ON DELETE CASCADE,
  days integer NOT NULL CHECK (days IN (7,14,30,60,90)),
  PRIMARY KEY (account_id,days)
);
