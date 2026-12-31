create table reminder (
    event_id uuid primary key,
    owner_id varchar(64) not null,
    revision bigint not null,
    departure date,
    unique(owner_id, revision)
);
