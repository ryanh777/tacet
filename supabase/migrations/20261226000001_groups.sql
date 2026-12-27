-- Step 1: profiles, groups, memberships and invites.
--
-- The app may only READ these tables, filtered by row-level security (RLS).
-- Every change goes through a function below, so the rules live on the server.

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null check (name = btrim(name) and char_length(name) between 1 and 50),
  created_at timestamptz not null default now()
);

create table public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (name = btrim(name) and char_length(name) between 1 and 60),
  -- The creator, or the longest-standing member once the creator has left.
  owner_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.memberships (
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
create index memberships_user_id_idx on public.memberships (user_id);
create index groups_owner_id_idx on public.groups (owner_id);

-- One live invite per group. The app can't read this table at all.
create table public.invites (
  group_id uuid primary key references public.groups (id) on delete cascade,
  code text not null unique,
  expires_at timestamptz not null
);

-- Row-level security ---------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.groups enable row level security;
alter table public.memberships enable row level security;
alter table public.invites enable row level security;

revoke all on public.profiles, public.groups, public.memberships, public.invites
  from public, anon, authenticated;
grant select on public.profiles, public.groups, public.memberships to authenticated;

-- These run as the table owner. Without that, the memberships policy would
-- need to query memberships and recurse forever.
create function private.is_member(p_group_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memberships
    where group_id = p_group_id and user_id = (select auth.uid())
  );
$$;

create function private.shares_group_with(p_user_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.memberships mine
    join public.memberships theirs using (group_id)
    where mine.user_id = (select auth.uid()) and theirs.user_id = p_user_id
  );
$$;

create policy "read own and fellow members' profiles" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or private.shares_group_with(id));

create policy "read own groups" on public.groups
  for select to authenticated using (private.is_member(id));

create policy "read memberships of own groups" on public.memberships
  for select to authenticated using (private.is_member(group_id));

-- Internal helpers -----------------------------------------------------------

create function private.require_user() returns uuid
language plpgsql stable set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  return auth.uid();
end;
$$;

-- 12 characters from a 32-letter alphabet (no 0/O or 1/I): 60 random bits.
create function private.new_invite_code() returns text
language sql volatile set search_path = '' as $$
  select string_agg(
    substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', get_byte(b.bytes, i) % 32 + 1, 1), ''
  )
  from (select extensions.gen_random_bytes(12) as bytes) b, generate_series(0, 11) i;
$$;

create function private.normalize_code(p_code text) returns text
language sql immutable set search_path = '' as $$
  select regexp_replace(upper(coalesce(p_code, '')), '[^A-Z0-9]', '', 'g');
$$;

-- Functions the app calls ----------------------------------------------------

create function public.set_name(p_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
begin
  insert into public.profiles (id, name) values (v_user, btrim(p_name))
  on conflict (id) do update set name = excluded.name;
end;
$$;

create function public.create_group(p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
  v_group uuid;
begin
  insert into public.groups (name, owner_id) values (btrim(p_name), v_user)
  returning id into v_group;
  insert into public.memberships (group_id, user_id) values (v_group, v_user);
  return v_group;
end;
$$;

-- Returns the group's live invite, replacing it first if it has expired.
create function public.get_invite(p_group_id uuid)
returns table (code text, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform private.require_user();
  if not private.is_member(p_group_id) then
    raise exception 'not_a_member';
  end if;

  insert into public.invites as i (group_id, code, expires_at)
  values (p_group_id, private.new_invite_code(), now() + interval '7 days')
  on conflict (group_id) do update
    set code = excluded.code, expires_at = excluded.expires_at
    where i.expires_at <= now();

  return query
    select i.code, i.expires_at from public.invites i where i.group_id = p_group_id;
end;
$$;

create function public.reset_invite(p_group_id uuid)
returns table (code text, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_user uuid := private.require_user();
begin
  if not private.is_member(p_group_id) or not exists (
    select 1 from public.groups g where g.id = p_group_id and g.owner_id = v_user
  ) then
    raise exception 'not_the_owner';
  end if;

  return query
    insert into public.invites as i (group_id, code, expires_at)
    values (p_group_id, private.new_invite_code(), now() + interval '7 days')
    on conflict (group_id) do update
      set code = excluded.code, expires_at = excluded.expires_at
    returning i.code, i.expires_at;
end;
$$;

-- Lets someone holding a valid invite see which group it is before joining.
create function public.preview_invite(p_code text)
returns table (group_id uuid, group_name text, already_member boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform private.require_user();
  return query
    select g.id, g.name, private.is_member(g.id)
    from public.invites i join public.groups g on g.id = i.group_id
    where i.code = private.normalize_code(p_code) and i.expires_at > now();
  if not found then
    raise exception 'invite_invalid';
  end if;
end;
$$;

create function public.join_group(p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
  v_group uuid;
begin
  -- Lock the group first, then check the invite, so joining can't interleave
  -- with the last member leaving.
  select g.id into v_group
  from public.groups g
  where g.id = (
    select i.group_id from public.invites i where i.code = private.normalize_code(p_code)
  )
  for update;

  if v_group is null or not exists (
    select 1 from public.invites i
    where i.group_id = v_group
      and i.code = private.normalize_code(p_code)
      and i.expires_at > now()
  ) then
    raise exception 'invite_invalid';
  end if;

  insert into public.memberships (group_id, user_id) values (v_group, v_user)
  on conflict do nothing;
  return v_group;
end;
$$;

-- Ownership passes to the longest-standing member; an empty group is deleted.
create function public.leave_group(p_group_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
  v_next uuid;
begin
  perform 1 from public.groups where id = p_group_id for update;

  delete from public.memberships where group_id = p_group_id and user_id = v_user;
  if not found then
    raise exception 'not_a_member';
  end if;

  select user_id into v_next from public.memberships
  where group_id = p_group_id order by joined_at, user_id limit 1;

  if v_next is null then
    delete from public.groups where id = p_group_id;
  else
    update public.groups set owner_id = v_next
    where id = p_group_id and (owner_id = v_user or owner_id is null);
  end if;
end;
$$;

-- Postgres lets everyone run new functions by default; allow only what's needed.
revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_member(uuid), private.shares_group_with(uuid)
  to authenticated;

revoke execute on function
  public.set_name(text), public.create_group(text), public.get_invite(uuid),
  public.reset_invite(uuid), public.preview_invite(text), public.join_group(text),
  public.leave_group(uuid)
  from public, anon;
grant execute on function
  public.set_name(text), public.create_group(text), public.get_invite(uuid),
  public.reset_invite(uuid), public.preview_invite(text), public.join_group(text),
  public.leave_group(uuid)
  to authenticated;
