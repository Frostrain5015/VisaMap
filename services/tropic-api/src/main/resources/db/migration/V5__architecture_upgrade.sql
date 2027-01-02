-- 架构升级 V5：
-- 1) Outbox 增加状态机与死信隔离（pending / dead_letter）及复合扫描索引；
-- 2) 收藏夹从整块工作区 JSON 拆分为细粒度关系表 workspace_favorite，消除跨端无关操作的乐观锁 409 误冲突。
alter table reminder_outbox add column status varchar(16) default 'pending' not null;
alter table reminder_outbox add column last_error varchar(240);
create index outbox_status_due on reminder_outbox(status, next_try);

alter table workspace add column favs_migrated boolean default false not null;

create table workspace_favorite (
    subject varchar(512) not null,
    item_key varchar(200) not null,
    sort_order integer not null default 0,
    created_at bigint not null,
    primary key(subject, item_key)
);
create index workspace_fav_order on workspace_favorite(subject, sort_order, created_at);
