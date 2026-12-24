CREATE TABLE vm_traveler (
  account_id uuid NOT NULL REFERENCES vm_account(id) ON DELETE CASCADE,
  id text NOT NULL,
  attributes jsonb NOT NULL,
  PRIMARY KEY(account_id,id)
);
CREATE TABLE vm_document_instance (
  account_id uuid NOT NULL,
  traveler_id text NOT NULL,
  id text NOT NULL,
  type_id text NOT NULL,
  issuer_id text NOT NULL,
  state text NOT NULL CHECK(state IN ('active','archived','revoked','unverified','demo')),
  row_version integer NOT NULL CHECK(row_version > 0),
  attributes jsonb NOT NULL,
  PRIMARY KEY(account_id,id),
  UNIQUE(account_id,traveler_id,id),
  FOREIGN KEY(account_id,traveler_id) REFERENCES vm_traveler(account_id,id)
);
CREATE INDEX vm_document_instance_owner ON vm_document_instance(account_id,traveler_id,state);
CREATE TABLE vm_authorization_instance (
  account_id uuid NOT NULL,
  traveler_id text NOT NULL,
  id text NOT NULL,
  bound_document_id text NOT NULL,
  type_id text,
  state text NOT NULL CHECK(state IN ('active','archived','revoked','unverified','demo')),
  row_version integer NOT NULL CHECK(row_version > 0),
  attributes jsonb NOT NULL,
  PRIMARY KEY(account_id,id),
  UNIQUE(account_id,traveler_id,id),
  FOREIGN KEY(account_id,traveler_id,bound_document_id) REFERENCES vm_document_instance(account_id,traveler_id,id)
);
CREATE INDEX vm_authorization_instance_bound ON vm_authorization_instance(account_id,bound_document_id,state);
CREATE TABLE vm_context_records (
  account_id uuid NOT NULL REFERENCES vm_account(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK(kind IN ('fact','stay','history_coverage')),
  id text NOT NULL,
  traveler_id text NOT NULL,
  attributes jsonb NOT NULL,
  PRIMARY KEY(account_id,kind,id),
  FOREIGN KEY(account_id,traveler_id) REFERENCES vm_traveler(account_id,id)
);
CREATE INDEX vm_context_owner ON vm_context_records(account_id,traveler_id,kind);
CREATE TABLE vm_normalized_preferences (
  account_id uuid PRIMARY KEY REFERENCES vm_account(id) ON DELETE CASCADE,
  revision integer NOT NULL CHECK(revision >= 0),
  attributes jsonb NOT NULL,
  migration jsonb NOT NULL
);
CREATE TABLE vm_archive_migration_backup (
  account_id uuid PRIMARY KEY REFERENCES vm_account(id) ON DELETE CASCADE,
  source_version integer NOT NULL,
  source_sha256 text NOT NULL,
  original_archive jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE vm_policy_publication (
  id text PRIMARY KEY,
  content_sha256 text NOT NULL UNIQUE,
  engine_version text NOT NULL,
  status text NOT NULL CHECK(status IN ('draft','reviewed','published')),
  review_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz
);
CREATE TABLE vm_policy_catalog (
  publication_id text NOT NULL REFERENCES vm_policy_publication(id),
  kind text NOT NULL CHECK(kind IN ('document','authorization','destination','territory_set','source')),
  id text NOT NULL,
  definition jsonb NOT NULL,
  PRIMARY KEY(publication_id,kind,id)
);
CREATE TABLE vm_policy_route (
  publication_id text NOT NULL REFERENCES vm_policy_publication(id),
  id text NOT NULL,
  destination_id text NOT NULL,
  document_type_id text NOT NULL,
  purpose_ids text[] NOT NULL,
  nationality_ids text[] NOT NULL,
  definition jsonb NOT NULL,
  PRIMARY KEY(publication_id,id)
);
CREATE INDEX vm_policy_route_scope ON vm_policy_route(publication_id,document_type_id,destination_id);
CREATE TABLE vm_policy_active (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
  publication_id text NOT NULL REFERENCES vm_policy_publication(id)
);
CREATE TABLE vm_policy_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  action text NOT NULL,
  publication_id text NOT NULL REFERENCES vm_policy_publication(id),
  note text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
