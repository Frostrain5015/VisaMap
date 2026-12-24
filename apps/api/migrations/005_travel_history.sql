ALTER TABLE vm_authorization_instance ADD CONSTRAINT vm_authorization_exact_binding UNIQUE(account_id,traveler_id,bound_document_id,id);
CREATE TABLE vm_travel_history (
  account_id uuid NOT NULL,
  id text NOT NULL,
  traveler_id text NOT NULL,
  jurisdiction_id text NOT NULL,
  document_id text,
  authorization_id text,
  entry_on date NOT NULL,
  exit_on date NOT NULL CHECK(exit_on>=entry_on),
  status text NOT NULL CHECK(status IN ('actual','planned')),
  kind text NOT NULL CHECK(kind IN ('visit','transit')),
  uses_authorization_entry boolean NOT NULL DEFAULT false,
  title text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  PRIMARY KEY(account_id,id),
  FOREIGN KEY(account_id,traveler_id) REFERENCES vm_traveler(account_id,id) ON DELETE CASCADE,
  FOREIGN KEY(account_id,traveler_id,document_id) REFERENCES vm_document_instance(account_id,traveler_id,id),
  FOREIGN KEY(account_id,traveler_id,document_id,authorization_id) REFERENCES vm_authorization_instance(account_id,traveler_id,bound_document_id,id),
  CHECK(authorization_id IS NULL OR document_id IS NOT NULL),
  CHECK(NOT uses_authorization_entry OR authorization_id IS NOT NULL)
);
CREATE INDEX vm_travel_history_owner_date ON vm_travel_history(account_id,traveler_id,entry_on,exit_on);
CREATE INDEX vm_travel_history_authorization ON vm_travel_history(account_id,authorization_id) WHERE uses_authorization_entry;
INSERT INTO vm_travel_history(account_id,id,traveler_id,jurisdiction_id,document_id,authorization_id,entry_on,exit_on,status,kind,uses_authorization_entry,title,notes)
SELECT account_id,id,traveler_id,attributes->>'jurisdictionId',attributes->>'documentId',attributes->>'authorizationId',(attributes->>'entryOn')::date,(attributes->>'exitOn')::date,COALESCE(attributes->>'status','actual'),COALESCE(attributes->>'kind','visit'),COALESCE((attributes->>'usesAuthorizationEntry')::boolean,false),COALESCE(attributes->>'title',''),COALESCE(attributes->>'notes','') FROM vm_context_records WHERE kind='stay';
DELETE FROM vm_context_records WHERE kind='stay';
