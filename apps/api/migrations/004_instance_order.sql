ALTER TABLE vm_document_instance ADD COLUMN ordinal integer NOT NULL DEFAULT 0;
ALTER TABLE vm_authorization_instance ADD COLUMN ordinal integer NOT NULL DEFAULT 0;
UPDATE vm_document_instance n SET ordinal=l.ordinal FROM vm_travel_document l WHERE n.account_id=l.account_id AND n.id=l.id;
UPDATE vm_authorization_instance n SET ordinal=l.ordinal FROM vm_authorization l WHERE n.account_id=l.account_id AND n.id=l.id;
