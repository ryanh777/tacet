-- Step 5: interests, notification settings and push notifications.
--
-- Triggers decide who hears about what. Messages go to Expo's push service, which
-- passes them to Apple. pg_net sends them only after the transaction commits, so an
-- action that fails never notifies anyone.
--
-- Nothing may be sent about responses to an open idea.

create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;

-- Only the person themselves can see these, through my_settings.
create table private.settings (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  interests text[] not null default '{}',
  notify_ideas boolean not null default true,
  notify_plans boolean not null default true,
  -- "Still on?" questions and plans being called off.
  notify_changes boolean not null default true
);

-- One row per phone. A phone belongs to whoever signed in on it last.
create table private.push_tokens (
  token text primary key check (token ~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]{1,100}\]$'),
  user_id uuid not null references public.profiles (id) on delete cascade
);
create index push_tokens_user_id_idx on private.push_tokens (user_id);

-- Where to send. No row means don't send, which is the case for local development.
create table private.push_config (
  only_row boolean primary key default true check (only_row),
  url text not null
);

-- Messages waiting for Expo's answer, then tickets waiting for the delivery receipt.
create table private.push_batches (
  request_id bigint primary key,
  messages jsonb not null,
  attempts integer not null default 1,
  sent_at timestamptz not null default now()
);
create table private.push_tickets (
  ticket_id text primary key,
  token text not null,
  created_at timestamptz not null default now(),
  -- The request that asked for this ticket's receipt, once there is one.
  request_id bigint
);

alter table private.settings enable row level security;
alter table private.push_tokens enable row level security;
alter table private.push_config enable row level security;
alter table private.push_batches enable row level security;
alter table private.push_tickets enable row level security;
revoke all on private.settings, private.push_tokens, private.push_config,
  private.push_batches, private.push_tickets
  from public, anon, authenticated;

-- Sending --------------------------------------------------------------------

create function private.push_post(p_path text, p_body jsonb) returns bigint
language sql volatile set search_path = '' as $$
  select net.http_post(
    url := c.url || p_path,
    body := p_body,
    headers := '{"Content-Type": "application/json", "Accept": "application/json"}'::jsonb,
    timeout_milliseconds := 15000
  )
  from private.push_config c;
$$;

create function private.notify(p_users uuid[], p_kind text, p_group_id uuid, p_body text)
returns void
language plpgsql set search_path = '' as $$
declare
  v_batch jsonb;
begin
  if not exists (select 1 from private.push_config) then
    return;
  end if;
  -- Expo takes at most 100 messages at a time.
  for v_batch in
    select jsonb_agg(message) from (
      select
        jsonb_build_object(
          'to', t.token,
          'title', g.name,
          'body', p_body,
          'sound', 'default',
          'data', jsonb_build_object('url', '/group/' || g.id)
        ) as message,
        (row_number() over (order by t.token) - 1) / 100 as batch
      from private.push_tokens t
      join public.groups g on g.id = p_group_id
      left join private.settings s on s.user_id = t.user_id
      where t.user_id = any (p_users)
        and case p_kind
          when 'idea' then coalesce(s.notify_ideas, true)
          when 'plan' then coalesce(s.notify_plans, true)
          when 'change' then coalesce(s.notify_changes, true)
        end
    ) messages
    group by batch
  loop
    insert into private.push_batches (request_id, messages)
    values (private.push_post('/send', v_batch), v_batch);
  end loop;
exception when others then
  -- A notification problem must never stop someone posting, answering or backing out.
  raise warning 'notification failed: %', sqlerrm;
end;
$$;

create function private.group_members(p_group_id uuid) returns uuid[]
language sql stable set search_path = '' as $$
  select array_agg(user_id) from public.memberships where group_id = p_group_id;
$$;

-- What people hear about -----------------------------------------------------

-- Includes the poster: if every phone but one buzzed, it would show who posted.
create function private.on_idea_posted() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform private.notify(
    private.group_members(new.group_id), 'idea', new.group_id,
    format('New idea: “%s”', new.title)
  );
  return null;
end;
$$;
create trigger notify_idea_posted after insert on public.ideas
  for each row execute function private.on_idea_posted();

-- The whole group, because anyone can still join.
create function private.on_plan_made() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform private.notify(
    private.group_members(new.group_id), 'plan', new.group_id,
    (select format('It’s on: “%s”. See when, and who’s going.', title)
     from public.ideas where id = new.idea_id)
  );
  return null;
end;
$$;
create trigger notify_plan_made after insert on public.plans
  for each row execute function private.on_plan_made();

-- Whoever was still on the plan.
create function private.on_plan_called_off() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform private.notify(
    (select array_agg(user_id) from public.attendees where idea_id = new.idea_id),
    'change', new.group_id,
    (select format('“%s” is called off. Too many people dropped out.', title)
     from public.ideas where id = new.idea_id)
  );
  return null;
end;
$$;
create trigger notify_plan_called_off after update on public.plans
  for each row when (new.called_off and not old.called_off)
  execute function private.on_plan_called_off();

-- Everyone who has just been asked whether they're still in.
create function private.on_asked() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_plan record;
begin
  for v_plan in
    select n.idea_id, i.group_id, i.title, array_agg(n.user_id) as users
    from new_rows n
    join old_rows o using (idea_id, user_id)
    join public.ideas i on i.id = n.idea_id
    where n.asked and not o.asked
    group by n.idea_id, i.group_id, i.title
  loop
    perform private.notify(
      v_plan.users, 'change', v_plan.group_id,
      format('Several people dropped out of “%s”. Are you still in?', v_plan.title)
    );
  end loop;
  return null;
end;
$$;
create trigger notify_asked after update on public.attendees
  referencing old table as old_rows new table as new_rows
  for each statement execute function private.on_asked();

-- Following up ---------------------------------------------------------------

-- Runs every five minutes. Retries failed sends and forgets phones that have
-- uninstalled the app, which Expo reports either at once or in a later receipt.
create function private.follow_up_pushes() returns void
language plpgsql set search_path = '' as $$
declare
  v_row record;
  v_request bigint;
begin
  for v_row in
    select b.*, r.status_code, r.content
    from private.push_batches b join net._http_response r on r.id = b.request_id
    for update of b
  loop
    delete from private.push_batches where request_id = v_row.request_id;
    if v_row.status_code = 200 then
      -- Tickets come back in the same order as the messages.
      insert into private.push_tickets (ticket_id, token)
        select t.ticket ->> 'id', v_row.messages -> (t.n::integer - 1) ->> 'to'
        from jsonb_array_elements(v_row.content::jsonb -> 'data') with ordinality t (ticket, n)
        where t.ticket ->> 'status' = 'ok'
        on conflict do nothing;
      delete from private.push_tokens where token in (
        select v_row.messages -> (t.n::integer - 1) ->> 'to'
        from jsonb_array_elements(v_row.content::jsonb -> 'data') with ordinality t (ticket, n)
        where t.ticket -> 'details' ->> 'error' = 'DeviceNotRegistered'
      );
    elsif v_row.attempts < 3
      and (v_row.status_code is null or v_row.status_code = 429 or v_row.status_code >= 500)
    then
      v_request := private.push_post('/send', v_row.messages);
      if v_request is not null then
        insert into private.push_batches (request_id, messages, attempts)
        values (v_request, v_row.messages, v_row.attempts + 1);
      end if;
    else
      raise warning 'push batch dropped, status %: %', v_row.status_code, left(v_row.content, 300);
    end if;
  end loop;

  -- Receipts that have arrived.
  delete from private.push_tokens where token in (
    select t.token
    from private.push_tickets t join net._http_response r on r.id = t.request_id
    where r.status_code = 200
      and r.content::jsonb -> 'data' -> t.ticket_id -> 'details' ->> 'error'
        = 'DeviceNotRegistered'
  );
  delete from private.push_tickets t using net._http_response r where r.id = t.request_id;

  -- Expo suggests asking for receipts 15 minutes after sending.
  if exists (
    select 1 from private.push_tickets
    where request_id is null and created_at < now() - interval '15 minutes'
  ) then
    with due as (
      select ticket_id from private.push_tickets
      where request_id is null and created_at < now() - interval '15 minutes'
      order by created_at limit 1000
    ), request as (
      select private.push_post(
        '/getReceipts', jsonb_build_object('ids', (select jsonb_agg(ticket_id) from due))
      ) as id
    )
    update private.push_tickets set request_id = request.id
    from request where ticket_id in (select ticket_id from due);
  end if;

  -- Anything that never got an answer.
  delete from private.push_batches where sent_at < now() - interval '1 day';
  delete from private.push_tickets where created_at < now() - interval '1 day';
  delete from cron.job_run_details where end_time < now() - interval '2 days';
end;
$$;

select cron.schedule('follow-up-pushes', '*/5 * * * *', 'select private.follow_up_pushes()');

-- Functions the app calls ----------------------------------------------------

create function public.register_push_token(p_token text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
begin
  insert into private.push_tokens (token, user_id) values (p_token, v_user)
  on conflict (token) do update set user_id = excluded.user_id;
end;
$$;

create function public.remove_push_token(p_token text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
begin
  delete from private.push_tokens where token = p_token and user_id = v_user;
end;
$$;

create function public.my_settings() returns table (
  interests text[], notify_ideas boolean, notify_plans boolean, notify_changes boolean
)
language sql stable security definer set search_path = '' as $$
  select
    coalesce(s.interests, '{}'), coalesce(s.notify_ideas, true),
    coalesce(s.notify_plans, true), coalesce(s.notify_changes, true)
  from (select 1) one
  left join private.settings s on s.user_id = (select auth.uid());
$$;

create function public.save_settings(
  p_interests text[], p_notify_ideas boolean, p_notify_plans boolean, p_notify_changes boolean
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
  v_interests text[];
begin
  select coalesce(array_agg(distinct btrim(i)), '{}') into v_interests
  from unnest(p_interests) i where btrim(i) <> '';
  if cardinality(v_interests) > 30
    or exists (select 1 from unnest(v_interests) i where char_length(i) > 50)
  then
    raise exception 'too_many_interests';
  end if;

  insert into private.settings (user_id, interests, notify_ideas, notify_plans, notify_changes)
  values (v_user, v_interests, p_notify_ideas, p_notify_plans, p_notify_changes)
  on conflict (user_id) do update set
    interests = excluded.interests,
    notify_ideas = excluded.notify_ideas,
    notify_plans = excluded.notify_plans,
    notify_changes = excluded.notify_changes;
end;
$$;

revoke execute on function
  private.push_post(text, jsonb), private.notify(uuid[], text, uuid, text),
  private.group_members(uuid), private.on_idea_posted(), private.on_plan_made(),
  private.on_plan_called_off(), private.on_asked(), private.follow_up_pushes()
  from public, anon, authenticated;
revoke execute on function
  public.register_push_token(text), public.remove_push_token(text), public.my_settings(),
  public.save_settings(text[], boolean, boolean, boolean)
  from public, anon;
grant execute on function
  public.register_push_token(text), public.remove_push_token(text), public.my_settings(),
  public.save_settings(text[], boolean, boolean, boolean)
  to authenticated;
