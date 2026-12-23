create table if not exists public.careers (
  id text primary key,
  mode text not null check (mode in ('solo', 'coop')),
  owner_id uuid not null references auth.users (id) on delete cascade,
  member_ids uuid[] not null,
  code text unique,
  version integer not null default 1 check (version > 0),
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  updated_at timestamptz not null default now(),
  constraint careers_code_mode_check check (
    (mode = 'solo' and code is null)
    or (mode = 'coop' and code ~ '^GS-[A-Z0-9]{6}$')
  ),
  constraint careers_members_check check (
    cardinality(member_ids) between 1 and 2
    and owner_id = any(member_ids)
  )
);

create index if not exists careers_member_ids_idx
  on public.careers using gin (member_ids);

alter table public.careers enable row level security;

create table if not exists public.code_accounts (
  id uuid primary key references auth.users (id) on delete cascade,
  code_lookup_hash text not null unique,
  code_salt text not null,
  code_hash text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.code_sessions (
  token_hash text primary key,
  account_id uuid not null references public.code_accounts (id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists code_sessions_expiry_idx
  on public.code_sessions (expires_at);

create table if not exists public.code_login_attempts (
  source_hash text primary key,
  window_started_at timestamptz not null,
  attempts integer not null check (attempts > 0)
);

alter table public.code_accounts enable row level security;
alter table public.code_sessions enable row level security;
alter table public.code_login_attempts enable row level security;

revoke all on table public.careers, public.code_accounts, public.code_sessions, public.code_login_attempts
  from anon, authenticated;
grant all on table public.careers, public.code_accounts, public.code_sessions, public.code_login_attempts
  to service_role;

drop policy if exists "Members can read careers" on public.careers;
create policy "Members can read careers"
  on public.careers for select to authenticated
  using (auth.uid() = owner_id or auth.uid() = any(member_ids));

drop policy if exists "Owners can create careers" on public.careers;
create policy "Owners can create careers"
  on public.careers for insert to authenticated
  with check (auth.uid() = owner_id and auth.uid() = any(member_ids));

drop policy if exists "Members can update career data" on public.careers;
create policy "Members can update career data"
  on public.careers for update to authenticated
  using (auth.uid() = owner_id or auth.uid() = any(member_ids))
  with check (auth.uid() = owner_id or auth.uid() = any(member_ids));

drop policy if exists "Owners can delete careers" on public.careers;
create policy "Owners can delete careers"
  on public.careers for delete to authenticated
  using (auth.uid() = owner_id);

create or replace function public.consume_code_login_attempt(source_hash text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  attempts_used integer;
begin
  delete from public.code_login_attempts
    where window_started_at < now() - interval '1 day';

  insert into public.code_login_attempts as rate_limit
    (source_hash, window_started_at, attempts)
  values (source_hash, now(), 1)
  on conflict (source_hash) do update
    set window_started_at = case
          when rate_limit.window_started_at <= now() - interval '10 minutes' then now()
          else rate_limit.window_started_at
        end,
        attempts = case
          when rate_limit.window_started_at <= now() - interval '10 minutes' then 1
          else rate_limit.attempts + 1
        end
  returning rate_limit.attempts into attempts_used;

  return attempts_used <= 10;
end;
$$;

revoke all on function public.consume_code_login_attempt(text) from public, anon, authenticated;
grant execute on function public.consume_code_login_attempt(text) to service_role;

drop function if exists public.join_career(text);
