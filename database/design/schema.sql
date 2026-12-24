-- VisaMap architecture draft, 2026-10-04. NOT an applied migration.
-- Requires PostgreSQL 15+ (NULLS NOT DISTINCT) and btree_gist.
-- Publish validation, auth, expression validation and immutable-version guards
-- are application/transaction responsibilities specified in the design document.
BEGIN;
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE SCHEMA IF NOT EXISTS visamap;
SET search_path = visamap, public;

CREATE TABLE jurisdiction (
  id text PRIMARY KEY,
  parent_id text REFERENCES jurisdiction(id),
  kind text NOT NULL CHECK (kind IN ('country', 'region', 'territory')),
  display_name text NOT NULL,
  flag_asset_key text,
  time_zone text NOT NULL
);
CREATE TABLE authority (
  id text PRIMARY KEY,
  jurisdiction_id text REFERENCES jurisdiction(id),
  display_name text NOT NULL
);
CREATE TABLE nationality (
  id text PRIMARY KEY,
  display_name text NOT NULL
);
CREATE TABLE purpose (
  id text PRIMARY KEY,
  display_name text NOT NULL
);
CREATE TABLE territory_set (
  id text PRIMARY KEY,
  display_name text NOT NULL,
  flag_asset_key text
);
CREATE TABLE territory_membership (
  set_id text NOT NULL REFERENCES territory_set(id),
  jurisdiction_id text NOT NULL REFERENCES jurisdiction(id),
  effective_during daterange NOT NULL CHECK (NOT isempty(effective_during)),
  EXCLUDE USING gist (set_id WITH =, jurisdiction_id WITH =, effective_during WITH &&)
);

CREATE TABLE source_document (
  id uuid PRIMARY KEY,
  url text NOT NULL,
  publisher text NOT NULL,
  fetched_at timestamptz,
  content_hash text,
  snapshot_key text,
  license_note text NOT NULL,
  source_kind text NOT NULL CHECK (source_kind IN ('official', 'community', 'supplier'))
);
CREATE TABLE source_assertion (
  id uuid PRIMARY KEY,
  source_document_id uuid NOT NULL REFERENCES source_document(id),
  locator text NOT NULL,
  summary text NOT NULL,
  verified_at timestamptz,
  review_state text NOT NULL CHECK (review_state IN ('draft', 'verified', 'conflict', 'superseded'))
);

-- Stable catalog identities; mutable names do not identify user-held instances.
CREATE TABLE document_type (
  id text PRIMARY KEY,
  authority_id text NOT NULL REFERENCES authority(id),
  official_code text,
  display_name text NOT NULL,
  flag_asset_key text,
  family text NOT NULL CHECK (family IN ('passport', 'travel_permit', 'travel_document')),
  applicability text NOT NULL CHECK (applicability IN ('worldwide', 'explicit_scope')),
  source_assertion_id uuid REFERENCES source_assertion(id),
  supported boolean NOT NULL DEFAULT false,
  catalog_revision bigint NOT NULL DEFAULT 1 CHECK (catalog_revision > 0),
  UNIQUE (authority_id, official_code)
);
CREATE TABLE document_type_scope (
  document_type_id text NOT NULL REFERENCES document_type(id),
  jurisdiction_id text NOT NULL REFERENCES jurisdiction(id),
  PRIMARY KEY (document_type_id, jurisdiction_id)
);
CREATE TABLE authorization_type (
  id text PRIMARY KEY,
  authority_id text NOT NULL REFERENCES authority(id),
  official_code text,
  display_name text NOT NULL,
  flag_asset_key text,
  kind text NOT NULL CHECK (kind IN ('visa', 'endorsement', 'permit', 'eta', 'residence')),
  source_assertion_id uuid NOT NULL REFERENCES source_assertion(id),
  suggestions jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(suggestions) = 'object'),
  supported boolean NOT NULL DEFAULT false,
  catalog_revision bigint NOT NULL DEFAULT 1 CHECK (catalog_revision > 0),
  UNIQUE (authority_id, official_code)
);
CREATE TABLE authorization_type_purpose (
  authorization_type_id text NOT NULL REFERENCES authorization_type(id),
  purpose_id text NOT NULL REFERENCES purpose(id),
  PRIMARY KEY (authorization_type_id, purpose_id)
);

CREATE TABLE account (
  id uuid PRIMARY KEY,
  identity_subject text UNIQUE NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE traveler (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES account(id),
  label text NOT NULL,
  birth_on date,
  default_document_id uuid,
  row_version bigint NOT NULL DEFAULT 1,
  UNIQUE (owner_id, id)
);
CREATE TABLE traveler_nationality (
  owner_id uuid NOT NULL,
  traveler_id uuid NOT NULL,
  nationality_id text NOT NULL REFERENCES nationality(id),
  effective_during daterange NOT NULL CHECK (NOT isempty(effective_during)),
  FOREIGN KEY (owner_id, traveler_id) REFERENCES traveler(owner_id, id),
  EXCLUDE USING gist (traveler_id WITH =, nationality_id WITH =, effective_during WITH &&)
);
CREATE TABLE travel_document (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL,
  traveler_id uuid NOT NULL,
  document_type_id text NOT NULL REFERENCES document_type(id),
  nationality_id text REFERENCES nationality(id),
  label text NOT NULL CHECK (length(label) BETWEEN 1 AND 80),
  encrypted_number bytea,
  number_key_version text,
  issued_on date,
  valid_from date,
  valid_until date NOT NULL,
  state text NOT NULL CHECK (state IN ('active', 'archived', 'revoked', 'unverified')),
  row_version bigint NOT NULL DEFAULT 1,
  FOREIGN KEY (owner_id, traveler_id) REFERENCES traveler(owner_id, id),
  CHECK (valid_from IS NULL OR valid_from <= valid_until),
  CHECK (issued_on IS NULL OR issued_on <= valid_until),
  CHECK ((encrypted_number IS NULL) = (number_key_version IS NULL)),
  UNIQUE (owner_id, traveler_id, id)
);
ALTER TABLE traveler ADD FOREIGN KEY (owner_id, id, default_document_id)
  REFERENCES travel_document(owner_id, traveler_id, id) DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX travel_document_owner_idx ON travel_document(owner_id, traveler_id);

CREATE TABLE authorization (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL,
  traveler_id uuid NOT NULL,
  bound_document_id uuid NOT NULL,
  type_id text NOT NULL REFERENCES authorization_type(id),
  issued_on date,
  valid_from date,
  valid_until date NOT NULL,
  entry_deadline_on date,
  first_entered_on date,
  entry_allowance text NOT NULL CHECK (entry_allowance IN ('single', 'multiple')),
  per_entry_stay_value integer CHECK (per_entry_stay_value > 0),
  per_entry_stay_unit text CHECK (per_entry_stay_unit IN ('day', 'calendar_month')),
  scope_mode text NOT NULL CHECK (scope_mode IN ('type_default', 'explicit')),
  state text NOT NULL CHECK (state IN ('active', 'archived', 'revoked', 'unverified', 'demo')),
  row_version bigint NOT NULL DEFAULT 1,
  FOREIGN KEY (owner_id, traveler_id, bound_document_id)
    REFERENCES travel_document(owner_id, traveler_id, id),
  CHECK (valid_from IS NULL OR valid_from <= valid_until),
  CHECK (entry_deadline_on IS NULL OR entry_deadline_on <= valid_until),
  CHECK (first_entered_on IS NULL OR entry_deadline_on IS NULL OR first_entered_on <= entry_deadline_on),
  CHECK ((per_entry_stay_value IS NULL) = (per_entry_stay_unit IS NULL)),
  UNIQUE (owner_id, traveler_id, id)
);
CREATE INDEX authorization_bound_idx ON authorization(owner_id, traveler_id, bound_document_id);
CREATE TABLE authorization_purpose (
  authorization_id uuid NOT NULL REFERENCES authorization(id),
  purpose_id text NOT NULL REFERENCES purpose(id),
  PRIMARY KEY (authorization_id, purpose_id)
);
CREATE TABLE authorization_scope (
  authorization_id uuid NOT NULL REFERENCES authorization(id),
  jurisdiction_id text NOT NULL REFERENCES jurisdiction(id),
  PRIMARY KEY (authorization_id, jurisdiction_id)
);
CREATE TABLE authorization_use (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL,
  traveler_id uuid NOT NULL,
  authorization_id uuid NOT NULL,
  entered_on date NOT NULL,
  exited_on date,
  granted_stay_until date,
  FOREIGN KEY (owner_id, traveler_id, authorization_id)
    REFERENCES authorization(owner_id, traveler_id, id),
  CHECK (exited_on IS NULL OR exited_on >= entered_on)
);
CREATE TABLE stay_history (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL,
  traveler_id uuid NOT NULL,
  document_id uuid,
  jurisdiction_id text NOT NULL REFERENCES jurisdiction(id),
  entered_on date NOT NULL,
  exited_on date,
  verification text NOT NULL CHECK (verification IN ('declared', 'confirmed')),
  FOREIGN KEY (owner_id, traveler_id) REFERENCES traveler(owner_id, id),
  FOREIGN KEY (owner_id, traveler_id, document_id) REFERENCES travel_document(owner_id, traveler_id, id),
  CHECK (exited_on IS NULL OR exited_on >= entered_on)
);
CREATE INDEX stay_history_owner_idx ON stay_history(owner_id, traveler_id, entered_on);
CREATE TABLE history_completeness (
  owner_id uuid NOT NULL,
  traveler_id uuid NOT NULL,
  territory_set_id text NOT NULL REFERENCES territory_set(id),
  covered_during daterange NOT NULL CHECK (NOT isempty(covered_during)),
  confirmed_at timestamptz NOT NULL,
  FOREIGN KEY (owner_id, traveler_id) REFERENCES traveler(owner_id, id)
);

CREATE TABLE policy_route (
  id uuid PRIMARY KEY,
  stable_key text UNIQUE NOT NULL,
  kind text NOT NULL CHECK (kind IN ('visa_free', 'held_authorization', 'third_country', 'arrival', 'advance_application', 'domestic'))
);
CREATE TABLE policy_revision (
  id uuid PRIMARY KEY,
  route_id uuid NOT NULL REFERENCES policy_route(id),
  revision integer NOT NULL CHECK (revision > 0),
  effective_during daterange NOT NULL CHECK (NOT isempty(effective_during)),
  effective_basis text NOT NULL CHECK (effective_basis IN ('entry', 'full_trip')),
  review_state text NOT NULL CHECK (review_state IN ('draft', 'reviewed', 'withdrawn')),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  engine_schema_version integer NOT NULL CHECK (engine_schema_version > 0),
  expression jsonb NOT NULL CHECK (jsonb_typeof(expression) = 'object'),
  UNIQUE (route_id, revision)
);
CREATE TABLE policy_scope (
  revision_id uuid NOT NULL REFERENCES policy_revision(id),
  destination_id text NOT NULL REFERENCES jurisdiction(id),
  nationality_id text REFERENCES nationality(id),
  document_type_id text REFERENCES document_type(id),
  purpose_id text REFERENCES purpose(id),
  UNIQUE NULLS NOT DISTINCT (revision_id, destination_id, nationality_id, document_type_id, purpose_id)
);
CREATE INDEX policy_scope_lookup_idx ON policy_scope(destination_id, nationality_id, document_type_id, purpose_id, revision_id);
CREATE INDEX policy_revision_effective_idx ON policy_revision USING gist(effective_during);
CREATE TABLE policy_evidence (
  revision_id uuid NOT NULL REFERENCES policy_revision(id),
  assertion_id uuid NOT NULL REFERENCES source_assertion(id),
  PRIMARY KEY (revision_id, assertion_id)
);
CREATE TABLE policy_note (
  id uuid PRIMARY KEY,
  revision_id uuid NOT NULL REFERENCES policy_revision(id),
  target text NOT NULL CHECK (target IN ('travel_document', 'authorization', 'path')),
  template_key text NOT NULL,
  parameters jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(parameters) = 'object'),
  assertion_id uuid NOT NULL REFERENCES source_assertion(id)
);
CREATE TABLE publication (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  content_hash text NOT NULL UNIQUE,
  engine_min_version text NOT NULL
);
CREATE TABLE publication_item (
  publication_id uuid NOT NULL REFERENCES publication(id),
  revision_id uuid NOT NULL REFERENCES policy_revision(id),
  PRIMARY KEY (publication_id, revision_id)
);
CREATE TABLE active_publication (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  publication_id uuid NOT NULL REFERENCES publication(id)
);

CREATE TABLE outbox (
  id uuid PRIMARY KEY,
  event_key text NOT NULL UNIQUE,
  event_type text NOT NULL,
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz
);
CREATE TABLE job (
  id uuid PRIMARY KEY,
  dedupe_key text UNIQUE NOT NULL,
  job_type text NOT NULL,
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  next_attempt_at timestamptz NOT NULL,
  lease_until timestamptz,
  attempts integer NOT NULL DEFAULT 0,
  state text NOT NULL CHECK (state IN ('pending', 'running', 'done', 'failed'))
);
CREATE INDEX job_claim_idx ON job(state, next_attempt_at, lease_until);
CREATE TABLE audit_event (
  id uuid PRIMARY KEY,
  actor_id uuid REFERENCES account(id),
  action text NOT NULL,
  object_id text NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  metadata jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(metadata) = 'object')
);
-- Roles, RLS, immutable snapshots of catalogs, localization, authentication,
-- itinerary facts, extensions and reminders are specified in the architecture
-- but require subsequent migrations; this core draft is not a complete service.
COMMIT;
