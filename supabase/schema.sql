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

drop function if exists public.consume_code_login_attempt(text);
drop table if exists public.code_sessions;
drop table if exists public.code_login_attempts;
drop table if exists public.code_accounts;

alter table public.careers enable row level security;

revoke all on table public.careers from anon, authenticated;
grant select, delete on table public.careers to authenticated;
grant insert (id, mode, owner_id, member_ids, code, version, data, updated_at)
  on public.careers to authenticated;
grant update (data, version, updated_at)
  on public.careers to authenticated;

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

create or replace function public.join_career(invite_code text)
returns setof public.careers
language plpgsql
security definer
set search_path = ''
as $$
declare
  joining_user uuid := auth.uid();
begin
  if joining_user is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  return query
    select c.*
    from public.careers as c
    where c.code = upper(btrim(invite_code))
      and c.mode = 'coop'
      and joining_user = any(c.member_ids);
  if found then
    return;
  end if;

  if not exists (
    select 1 from public.careers as c
    where c.code = upper(btrim(invite_code)) and c.mode = 'coop'
  ) then
    raise exception 'No career matches this code' using errcode = 'P0002';
  end if;

  return query
    update public.careers as c
    set member_ids = array_append(c.member_ids, joining_user),
        version = c.version + 1,
        updated_at = now()
    where c.code = upper(btrim(invite_code))
      and c.mode = 'coop'
      and cardinality(c.member_ids) < 2
    returning c.*;
  if found then
    return;
  end if;

  raise exception 'This career is full' using errcode = '42501';
end;
$$;

revoke all on function public.join_career(text) from public;
grant execute on function public.join_career(text) to authenticated;
