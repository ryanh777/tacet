-- Step 4: joining a plan, backing out, and asking whether it's still on.
--
-- When over a third of the people going have dropped out, everyone left is asked
-- whether they're still in. With fewer than two people left, the plan is called off.

alter table public.plans
  add column called_off boolean not null default false,
  -- The most people going since the group was last asked. Brought up to date just
  -- before someone drops out, which is the only time it matters.
  add column most_going integer not null default 0;

-- True while this person has been asked "still on?" and hasn't answered.
alter table public.attendees add column asked boolean not null default false;

-- Takes someone off a plan. Callers must already hold a lock on the group.
create function private.drop_out(p_idea_id uuid, p_user_id uuid) returns void
language plpgsql set search_path = '' as $$
declare
  v_plan public.plans;
  v_before integer;
  v_after integer;
  v_most integer;
begin
  -- People dropping out of one plan take turns here, so each count is right.
  select * into v_plan from public.plans where idea_id = p_idea_id for update;
  select count(*) into v_before from public.attendees where idea_id = p_idea_id;

  delete from public.attendees where idea_id = p_idea_id and user_id = p_user_id;
  if not found or v_plan.called_off or v_plan.starts_at <= now() then
    return;
  end if;

  v_after := v_before - 1;
  v_most := greatest(v_plan.most_going, v_before);

  if v_after < 2 then
    update public.plans set called_off = true where idea_id = p_idea_id;
    update public.attendees set asked = false where idea_id = p_idea_id;
  elsif (v_most - v_after) * 3 > v_most then
    -- Over a third have gone. Ask, then measure any further drop from here.
    update public.attendees set asked = true where idea_id = p_idea_id;
    update public.plans set most_going = v_after where idea_id = p_idea_id;
  else
    update public.plans set most_going = v_most where idea_id = p_idea_id;
  end if;
end;
$$;

-- Checks that the caller may act on an upcoming plan, and locks it.
create function private.lock_open_plan(p_idea_id uuid) returns void
language plpgsql set search_path = '' as $$
declare
  v_group uuid;
begin
  select group_id into v_group from public.plans where idea_id = p_idea_id;
  -- Group first, then plan: the same order as everywhere else.
  perform 1 from public.groups where id = v_group for share;
  perform 1 from public.plans
  where idea_id = p_idea_id and not called_off and starts_at > now() for update;
  if not found or not private.is_member(v_group) then
    raise exception 'plan_closed';
  end if;
end;
$$;

-- Functions the app calls ----------------------------------------------------

create function public.join_plan(p_idea_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
begin
  perform private.lock_open_plan(p_idea_id);
  insert into public.attendees (idea_id, user_id) values (p_idea_id, v_user)
  on conflict do nothing;
end;
$$;

-- Does nothing if the caller isn't on the plan, so a double tap is harmless.
create function public.back_out(p_idea_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
begin
  perform private.lock_open_plan(p_idea_id);
  perform private.drop_out(p_idea_id, v_user);
end;
$$;

-- Answers "still on?" with yes. Answering no is backing out.
create function public.still_in(p_idea_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
begin
  perform private.lock_open_plan(p_idea_id);
  update public.attendees set asked = false where idea_id = p_idea_id and user_id = v_user;
end;
$$;

-- Leaving the group now counts as dropping out of its plans.
create or replace function public.leave_group(p_group_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
  v_next uuid;
  v_idea uuid;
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

  for v_idea in
    select p.idea_id from public.plans p join public.attendees t using (idea_id)
    where p.group_id = p_group_id and t.user_id = v_user
  loop
    perform private.drop_out(v_idea, v_user);
  end loop;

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

revoke execute on function private.drop_out(uuid, uuid), private.lock_open_plan(uuid)
  from public, anon, authenticated;
revoke execute on function
  public.join_plan(uuid), public.back_out(uuid), public.still_in(uuid)
  from public, anon;
grant execute on function
  public.join_plan(uuid), public.back_out(uuid), public.still_in(uuid)
  to authenticated;
