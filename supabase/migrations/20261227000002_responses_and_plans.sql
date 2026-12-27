-- Step 3: private responses, and turning an idea into a plan.
--
-- Responses live in the private schema, which the API doesn't expose. They are
-- deleted, along with the author, the moment an idea becomes a plan.

-- A row with no slots means "Not for me".
create table private.responses (
  idea_id uuid not null references public.ideas (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  primary key (idea_id, user_id)
);
create index responses_user_id_idx on private.responses (user_id);

create table private.response_slots (
  idea_id uuid not null,
  user_id uuid not null,
  slot_id uuid not null references public.time_slots (id) on delete cascade,
  primary key (slot_id, user_id),
  foreign key (idea_id, user_id) references private.responses (idea_id, user_id) on delete cascade
);
create index response_slots_response_idx on private.response_slots (idea_id, user_id);

-- The primary key means an idea can never have two plans.
create table public.plans (
  idea_id uuid primary key references public.ideas (id) on delete cascade,
  group_id uuid not null references public.groups (id) on delete cascade,
  starts_at timestamptz not null
);
create index plans_group_id_idx on public.plans (group_id);

-- Deliberately has no joining time: it would show who responded and when.
create table public.attendees (
  idea_id uuid not null references public.plans (idea_id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  primary key (idea_id, user_id)
);
create index attendees_user_id_idx on public.attendees (user_id);

alter table private.responses enable row level security;
alter table private.response_slots enable row level security;
alter table public.plans enable row level security;
alter table public.attendees enable row level security;

revoke all on private.responses, private.response_slots, public.plans, public.attendees
  from public, anon, authenticated;
grant select on public.plans, public.attendees to authenticated;

create policy "read plans of own groups" on public.plans
  for select to authenticated using (private.is_member(group_id));

create policy "read attendees of visible plans" on public.attendees
  for select to authenticated
  using (exists (select 1 from public.plans p where p.idea_id = attendees.idea_id));

-- An idea stays readable once it has become a plan.
drop policy "read open ideas in own groups" on public.ideas;
create policy "read open ideas and plans in own groups" on public.ideas
  for select to authenticated
  using (
    private.is_member(group_id)
    and (
      expires_at > now()
      or exists (select 1 from public.plans p where p.idea_id = ideas.id)
    )
  );

-- Posters of ideas that already exist count as going at every time.
insert into private.responses (idea_id, user_id)
  select idea_id, user_id from private.idea_authors;
insert into private.response_slots (idea_id, user_id, slot_id)
  select a.idea_id, a.user_id, s.id
  from private.idea_authors a join public.time_slots s using (idea_id);

-- Functions the app calls ----------------------------------------------------
--
-- Lock order everywhere: group first, then idea. Keeping to it avoids deadlocks.

-- Now also records the poster as going at every time.
create or replace function public.post_idea(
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
  perform 1 from public.groups where id = p_group_id for share;
  if not private.is_member(p_group_id) then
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
  insert into private.responses (idea_id, user_id) values (v_idea, v_user);
  insert into private.response_slots (idea_id, user_id, slot_id)
    select v_idea, v_user, s.id from public.time_slots s where s.idea_id = v_idea;
  return v_idea;
end;
$$;

-- Answers "I'd go" with the times that work, or "Not for me" with no times.
-- Can be called again to change the answer until the idea becomes a plan.
create function public.respond(p_idea_id uuid, p_slot_ids uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
  v_group uuid;
  v_min integer;
  v_open boolean;
  v_slot uuid;
  v_starts_at timestamptz;
begin
  select group_id into v_group from public.ideas where id = p_idea_id;
  perform 1 from public.groups where id = v_group for share;

  -- Responses to one idea take turns here, so each sees all the earlier ones.
  select min_people, expires_at > now() into v_min, v_open
  from public.ideas where id = p_idea_id for update;

  -- The same error whether the idea is gone, expired, planned or not theirs to see.
  if v_min is null or not v_open or not private.is_member(v_group)
    or exists (select 1 from public.plans where idea_id = p_idea_id)
  then
    raise exception 'idea_closed';
  end if;
  if exists (
    select 1 from private.idea_authors where idea_id = p_idea_id and user_id = v_user
  ) then
    raise exception 'poster_is_going';
  end if;
  if exists (
    select 1 from unnest(p_slot_ids) as wanted (id)
    where not exists (
      select 1 from public.time_slots s
      where s.id = wanted.id and s.idea_id = p_idea_id and s.starts_at > now()
    )
  ) then
    raise exception 'slot_gone';
  end if;

  delete from private.responses where idea_id = p_idea_id and user_id = v_user;
  insert into private.responses (idea_id, user_id) values (p_idea_id, v_user);
  insert into private.response_slots (idea_id, user_id, slot_id)
    select distinct p_idea_id, v_user, wanted.id from unnest(p_slot_ids) as wanted (id);

  -- The earliest upcoming time that has enough people, if any.
  select s.id, s.starts_at into v_slot, v_starts_at
  from public.time_slots s join private.response_slots r on r.slot_id = s.id
  where s.idea_id = p_idea_id and s.starts_at > now()
  group by s.id, s.starts_at
  having count(*) >= v_min
  order by s.starts_at
  limit 1;
  if v_slot is null then
    return;
  end if;

  insert into public.plans (idea_id, group_id, starts_at)
  values (p_idea_id, v_group, v_starts_at);
  -- Sorted by id, so the stored order doesn't show who responded first.
  insert into public.attendees (idea_id, user_id)
    select p_idea_id, r.user_id from private.response_slots r
    where r.slot_id = v_slot order by r.user_id;

  -- Nobody needs these any more, so don't keep them.
  delete from private.responses where idea_id = p_idea_id;
  delete from private.idea_authors where idea_id = p_idea_id;
end;
$$;

-- The caller's own answers to open ideas. Replaces my_idea_ids.
drop function public.my_idea_ids(uuid);
create function public.my_responses(p_group_id uuid)
returns table (idea_id uuid, is_mine boolean, slot_ids uuid[])
language sql stable security definer set search_path = '' as $$
  select
    r.idea_id,
    exists (
      select 1 from private.idea_authors a where a.idea_id = r.idea_id and a.user_id = r.user_id
    ),
    array(
      select s.slot_id from private.response_slots s
      where s.idea_id = r.idea_id and s.user_id = r.user_id
    )
  from private.responses r join public.ideas i on i.id = r.idea_id
  where i.group_id = p_group_id and r.user_id = (select auth.uid()) and i.expires_at > now();
$$;

-- Now refuses once the idea has become a plan.
create or replace function public.withdraw_idea(p_idea_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
begin
  -- Wait for any response in progress, which may be about to make the plan.
  perform 1 from public.ideas where id = p_idea_id for update;
  -- Becoming a plan erases the author, so this covers plans too. The error is the
  -- same whether the idea is someone else's, planned or doesn't exist.
  if not exists (
    select 1 from private.idea_authors where idea_id = p_idea_id and user_id = v_user
  ) then
    raise exception 'not_your_idea';
  end if;
  delete from public.ideas where id = p_idea_id;
end;
$$;

-- Now also removes the person's responses and takes them off the group's plans.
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

  -- The person's ideas stay: one vanishing as they leave would show who posted it.
  delete from private.idea_authors a using public.ideas i
  where i.id = a.idea_id and i.group_id = p_group_id and a.user_id = v_user;
  delete from private.responses r using public.ideas i
  where i.id = r.idea_id and i.group_id = p_group_id and r.user_id = v_user;
  delete from public.attendees t using public.plans p
  where p.idea_id = t.idea_id and p.group_id = p_group_id and t.user_id = v_user;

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

revoke execute on function public.respond(uuid, uuid[]), public.my_responses(uuid)
  from public, anon;
grant execute on function public.respond(uuid, uuid[]), public.my_responses(uuid)
  to authenticated;
