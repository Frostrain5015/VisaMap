ALTER TABLE vm_policy_catalog DROP CONSTRAINT vm_policy_catalog_kind_check;
ALTER TABLE vm_policy_catalog ADD CONSTRAINT vm_policy_catalog_kind_check
CHECK(kind IN ('document','authorization','destination','territory_set','source','discovery'));
