create table refresh_session
(
    token_hash char(64)     not null primary key,
    user_id    bigint       not null,
    expires_at datetime(6)  not null
) engine = InnoDB;

create index idx_refresh_session_expires_at on refresh_session (expires_at);

create table oauth_login_attempt
(
    provider     varchar(32) not null,
    state_hash   char(64)    not null,
    redirect_url text        not null,
    expires_at   datetime(6) not null,
    primary key (provider, state_hash)
) engine = InnoDB;

create index idx_oauth_login_attempt_expires_at on oauth_login_attempt (expires_at);
