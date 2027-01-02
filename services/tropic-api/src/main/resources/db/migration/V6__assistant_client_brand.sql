-- Optional OAuth client metadata is presentation only. Existing clients remain valid.
create table assistant_client_brand (
    client_id varchar(64) primary key references assistant_client(id) on delete cascade,
    logo_uri text,
    client_uri varchar(2048),
    runtime_logo text,
    runtime_site varchar(2048)
);
