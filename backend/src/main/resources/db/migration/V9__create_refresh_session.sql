create table refresh_session
(
    token_hash char(64)     not null primary key,
    user_id    bigint       not null,
    expires_at datetime(6)  not null
) engine = InnoDB;

create index idx_refresh_session_expires_at on refresh_session (expires_at);
