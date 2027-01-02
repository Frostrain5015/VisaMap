-- 旧版客户端仍使用 tropic，由本人在连接页选择访问模式。
alter table assistant_grant add column requested_scope varchar(32) not null default 'tropic';
