create table legacy_archive (
    subject varchar(512) primary key references workspace(subject),
    source_id varchar(128) not null unique,
    source_revision bigint not null,
    archive text not null,
    migrated_at timestamp with time zone default current_timestamp not null
);
