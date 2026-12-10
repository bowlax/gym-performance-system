-- One-time codes for the OAuth return hop. The redirect URL carries the
-- raw code. This table stores only its hash and a sealed session. The broker
-- redeems a code by deleting the row. No client role can read it.

create table public.broker_login_handoffs (
    code_hash text primary key,
    sealed_payload text not null,
    expires_at timestamptz not null
);

comment on table public.broker_login_handoffs is
    'Single-use OAuth login handoffs. Raw code is only in the redirect. Session tokens are sealed. Service role only.';

create index broker_login_handoffs_expires_at
    on public.broker_login_handoffs (expires_at);

alter table public.broker_login_handoffs enable row level security;

revoke all on table public.broker_login_handoffs from public;
revoke all on table public.broker_login_handoffs from anon;
revoke all on table public.broker_login_handoffs from authenticated;
grant select, insert, delete on table public.broker_login_handoffs to service_role;
