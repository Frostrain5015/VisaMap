-- MCP Events 与邮件订阅独立，撤销助手授权时外键自动停止推送。
create table mcp_event_subscription (
 id varchar(64) primary key,
 grant_id varchar(64) not null references assistant_grant(id) on delete cascade,
 subject varchar(512) not null,
 event_name varchar(80) not null,
 filters text not null,
 callback_url varchar(2048) not null,
 signing_secret text not null,
 expires_at bigint not null,
 baseline text,
 checked_at bigint not null default 0,
 created_at bigint not null
);
create index mcp_event_due on mcp_event_subscription(expires_at,subject);
create table mcp_event_delivery (
 id varchar(64) primary key,
 subscription_id varchar(64) not null references mcp_event_subscription(id) on delete cascade,
 body text not null,
 dedupe_key varchar(64) unique,
 attempts integer not null default 0,
 next_try bigint not null,
 status varchar(16) not null default 'pending',
 created_at bigint not null
);
create index mcp_event_delivery_due on mcp_event_delivery(status,next_try);
create table mcp_event_slot (
 subscription_id varchar(64) not null references mcp_event_subscription(id) on delete cascade,
 slot_key varchar(64) not null,
 primary key(subscription_id,slot_key)
);
