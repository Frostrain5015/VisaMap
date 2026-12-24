CREATE TABLE vm_query_document (
  account_id uuid NOT NULL,
  document_id text NOT NULL,
  ordinal integer NOT NULL,
  PRIMARY KEY (account_id,document_id),
  FOREIGN KEY (account_id,document_id) REFERENCES vm_travel_document(account_id,id) ON DELETE CASCADE
);
INSERT INTO vm_query_document(account_id,document_id,ordinal)
SELECT account_id,default_document_id,0 FROM vm_archive WHERE default_document_id IS NOT NULL;
