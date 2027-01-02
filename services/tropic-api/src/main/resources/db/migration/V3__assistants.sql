-- 授权码和访问凭据仅保存摘要。连接和草案独立于工作区乐观锁。
create table assistant_client (
 id varchar(64) primary key, label varchar(100) not null, redirects text not null, created bigint not null
);
create table assistant_grant (
 id varchar(64) primary key, subject varchar(512) not null, client varchar(64) not null references assistant_client(id),
 scope varchar(12) not null, redirect_uri text not null, challenge varchar(64) not null,
 code_hash varchar(64) unique, access_hash varchar(64) unique, refresh_hash varchar(64) unique,
 expires bigint not null, deadline bigint not null, last_used bigint
);
create index assistant_by_subject on assistant_grant(subject);
create table assistant_log (
 grant_id varchar(64) references assistant_grant(id) on delete cascade,
 used_at bigint not null, action varchar(64) not null
);
create index assistant_recent on assistant_log(grant_id, used_at);
create table trip_draft (
 id varchar(64) primary key, subject varchar(512) not null, grant_id varchar(64) references assistant_grant(id) on delete cascade,
 revision bigint not null, body text not null, created bigint not null, fingerprint varchar(64) unique not null
);
create table trip_task (
 subject varchar(512) not null, stop_id varchar(80) not null, title varchar(120) not null,
 primary key(subject,stop_id,title)
);
create table mail_preference (
 subject varchar(512) primary key, address varchar(320) not null, zone varchar(80) not null,
 expiry_days integer not null, changes boolean not null, last_digest text, checked bigint default 0 not null
);
create table mail_sent (event_key varchar(64) primary key, sent_at bigint not null);
