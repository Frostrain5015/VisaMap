-- 不落邮件正文与收件地址，仅保留投递凭据以阻止多次发送。
create table mail_receipt (
 event_key varchar(64) primary key, sent boolean not null, retry_at bigint not null, attempts integer not null
);
