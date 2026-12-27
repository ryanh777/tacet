-- Step 2: ideas and their time slots.
--
-- Who posted an idea is kept in the private schema, which the API doesn't expose.
-- The ideas table deliberately has no author and no posting time, because either
-- could give the poster away.

create table public.ideas (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  title text not null check (title = btrim(title) and char_length(title) between 1 and 100),
  details text not null default '' check (char_length(details) <= 2000),
  place text not null default '' check (char_length(place) <= 200),
  min_people integer not null default 3 check (min_people between 3 and 100),
  -- The start of the last time slot. Set by post_idea.
  expires_at timestamptz not null
);
create index ideas_group_id_idx on public.ideas (group_id, expires_at);

create table public.time_slots (
  id uuid primary key default gen_random_uuid(),
  idea_id uuid not null references public.ideas (id) on delete cascade,
  starts_at timestamptz not null,
  unique (idea_id, starts_at)
);

create table private.idea_authors (
  idea_id uuid primary key references public.ideas (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade
);
create index idea_authors_user_id_idx on private.idea_authors (user_id);

alter table public.ideas enable row level security;
alter table public.time_slots enable row level security;
alter table private.idea_authors enable row level security;

revoke all on public.ideas, public.time_slots, private.idea_authors
  from public, anon, authenticated;
grant select on public.ideas, public.time_slots to authenticated;

create policy "read open ideas in own groups" on public.ideas
  for select to authenticated
  using (expires_at > now() and private.is_member(group_id));

-- The subquery follows the policy above, so slots are visible only with their idea.
create policy "read slots of visible ideas" on public.time_slots
  for select to authenticated
  using (exists (select 1 from public.ideas i where i.id = idea_id));

-- Functions the app calls ----------------------------------------------------

create function public.post_idea(
  p_group_id uuid,
  p_title text,
  p_slots timestamptz[],
  p_details text default '',
  p_place text default '',
  p_min_people integer default 3
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
  v_idea uuid;
  v_slots timestamptz[];
begin
  -- The lock stops the poster leaving the group halfway through.
  perform 1 from public.memberships
  where group_id = p_group_id and user_id = v_user for share;
  if not found then
    raise exception 'not_a_member';
  end if;

  select array_agg(distinct s) into v_slots from unnest(p_slots) s where s is not null;
  if v_slots is null or cardinality(v_slots) > 10 then
    raise exception 'slot_count';
  end if;
  if exists (select 1 from unnest(v_slots) s where s <= now() or s > now() + interval '2 years') then
    raise exception 'slot_time';
  end if;

  insert into public.ideas (group_id, title, details, place, min_people, expires_at)
  values (
    p_group_id, btrim(p_title), btrim(coalesce(p_details, '')), btrim(coalesce(p_place, '')),
    p_min_people, (select max(s) from unnest(v_slots) s)
  )
  returning id into v_idea;
  insert into public.time_slots (idea_id, starts_at) select v_idea, s from unnest(v_slots) s;
  insert into private.idea_authors (idea_id, user_id) values (v_idea, v_user);
  return v_idea;
end;
$$;

-- The caller's own open ideas, so the app can offer to withdraw them.
create function public.my_idea_ids(p_group_id uuid) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select i.id
  from public.ideas i join private.idea_authors a on a.idea_id = i.id
  where i.group_id = p_group_id and a.user_id = (select auth.uid()) and i.expires_at > now();
$$;

create function public.withdraw_idea(p_idea_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
begin
  -- The same error whether the idea is someone else's or doesn't exist.
  delete from public.ideas i
  where i.id = p_idea_id and exists (
    select 1 from private.idea_authors a where a.idea_id = i.id and a.user_id = v_user
  );
  if not found then
    raise exception 'not_your_idea';
  end if;
end;
$$;

-- Same as before, plus: forget which ideas the person posted. The ideas stay,
-- because one vanishing as someone leaves would show who posted it.
create or replace function public.leave_group(p_group_id uuid) returns void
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

  delete from private.idea_authors a using public.ideas i
  where i.id = a.idea_id and i.group_id = p_group_id and a.user_id = v_user;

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

revoke execute on function
  public.post_idea(uuid, text, timestamptz[], text, text, integer),
  public.my_idea_ids(uuid), public.withdraw_idea(uuid)
  from public, anon;
grant execute on function
  public.post_idea(uuid, text, timestamptz[], text, text, integer),
  public.my_idea_ids(uuid), public.withdraw_idea(uuid)
  to authenticated;
