create table workspace (
    subject varchar(512) primary key,
    owner_id varchar(64) unique not null,
    revision bigint not null,
    payload text not null
);
create table reminder_outbox (
    event_id uuid primary key,
    owner_id varchar(64) not null,
    revision bigint not null,
    departure date,
    attempt_count int default 0 not null,
    next_try bigint default 0 not null
);
create index pending_reminders on reminder_outbox(next_try);
