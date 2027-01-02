-- Store one receipt per grant for safe consecutive MCP retries. Old pending drafts are never applied.
create table assistant_trip_write (
 grant_id varchar(64) primary key references assistant_grant(id) on delete cascade,
 revision bigint not null, fingerprint varchar(64) not null, response text not null
);
