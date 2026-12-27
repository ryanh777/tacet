-- Filtering, reporting, removing members and banning people.
--
-- Ideas are anonymous, so nothing here may show who posted one: not to the group, not to
-- whoever reported it, and not to the person who runs Tacet when they deal with a report.
-- supabase/README.md explains how to deal with reports.

-- Bans -----------------------------------------------------------------------

-- The email is kept only as a hash, so deleting the account and signing up again with the
-- same address doesn't undo a ban.
create table private.bans (
  email_hash bytea primary key,
  user_id uuid references auth.users (id) on delete set null
);
create index bans_user_id_idx on private.bans (user_id);

create function private.email_hash(p_email text) returns bytea
language sql immutable set search_path = '' as $$
  select sha256(convert_to(lower(p_email), 'UTF8'));
$$;

create function private.is_banned(p_user_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.bans where user_id = p_user_id)
    or exists (
      select 1 from auth.users u join private.bans b on b.email_hash = private.email_hash(u.email)
      where u.id = p_user_id
    );
$$;

-- Every function that changes something starts here, so a ban stops them all.
create or replace function private.require_user() returns uuid
language plpgsql stable set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  if private.is_banned(auth.uid()) then
    raise exception 'banned';
  end if;
  return auth.uid();
end;
$$;

-- The access rules on groups, memberships, ideas and plans all use these two. A banned
-- person can read nothing, but others still see their name: someone dropping off the member
-- list just as an idea disappears would show who had posted it.
create or replace function private.is_member(p_group_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memberships
    where group_id = p_group_id and user_id = (select auth.uid())
  ) and not private.is_banned((select auth.uid()));
$$;

create or replace function private.shares_group_with(p_user_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.memberships mine
    join public.memberships theirs using (group_id)
    where mine.user_id = (select auth.uid()) and theirs.user_id = p_user_id
  ) and not private.is_banned((select auth.uid()));
$$;

create function public.am_i_banned() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_banned((select auth.uid()));
$$;

create function private.ban(p_user_id uuid) returns void
language plpgsql set search_path = '' as $$
begin
  insert into private.bans (email_hash, user_id)
    select private.email_hash(email), id from auth.users where id = p_user_id
  on conflict (email_hash) do update set user_id = excluded.user_id;
  delete from private.push_tokens where user_id = p_user_id;
  -- Otherwise they could still be counted towards a new plan. Nobody can see this change.
  delete from private.responses where user_id = p_user_id;
end;
$$;

-- Leaving and being removed ---------------------------------------------------

create table private.removed_members (
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  primary key (group_id, user_id)
);
create index removed_members_user_id_idx on private.removed_members (user_id);

-- What leave_group did, for any member.
create function private.take_out(p_group_id uuid, p_user_id uuid) returns void
language plpgsql set search_path = '' as $$
declare
  v_next uuid;
  v_idea uuid;
begin
  perform 1 from public.groups where id = p_group_id for update;

  delete from public.memberships where group_id = p_group_id and user_id = p_user_id;
  if not found then
    raise exception 'not_a_member';
  end if;

  -- The person's ideas stay: one vanishing as they leave would show who posted it.
  delete from private.idea_authors a using public.ideas i
  where i.id = a.idea_id and i.group_id = p_group_id and a.user_id = p_user_id;
  delete from private.responses r using public.ideas i
  where i.id = r.idea_id and i.group_id = p_group_id and r.user_id = p_user_id;

  for v_idea in
    select p.idea_id from public.plans p join public.attendees t using (idea_id)
    where p.group_id = p_group_id and t.user_id = p_user_id
  loop
    perform private.drop_out(v_idea, p_user_id);
  end loop;

  select user_id into v_next from public.memberships
  where group_id = p_group_id order by joined_at, user_id limit 1;

  if v_next is null then
    delete from public.groups where id = p_group_id;
  else
    update public.groups set owner_id = v_next
    where id = p_group_id and (owner_id = p_user_id or owner_id is null);
  end if;
end;
$$;

create or replace function public.leave_group(p_group_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.take_out(p_group_id, private.require_user());
end;
$$;

-- Doesn't use require_user, because a banned person can still delete their account.
create or replace function public.delete_account() returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := (select auth.uid());
  v_group uuid;
begin
  if v_user is null then
    raise exception 'not_signed_in';
  end if;

  -- In a fixed order, so two people leaving at once can't block each other.
  for v_group in
    select group_id from public.memberships where user_id = v_user order by group_id
  loop
    perform private.take_out(v_group, v_user);
  end loop;

  delete from private.push_tickets
  where token in (select token from private.push_tokens where user_id = v_user);

  -- Everything else about them is removed with this row.
  delete from auth.users where id = v_user;
end;
$$;

-- Locks the group and checks that the caller owns it.
create function private.require_owner(p_group_id uuid) returns uuid
language plpgsql set search_path = '' as $$
declare
  v_user uuid := private.require_user();
begin
  perform 1 from public.groups where id = p_group_id and owner_id = v_user for update;
  if not found or not private.is_member(p_group_id) then
    raise exception 'not_the_owner';
  end if;
  return v_user;
end;
$$;

create function public.remove_member(p_group_id uuid, p_user_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if private.require_owner(p_group_id) = p_user_id then
    raise exception 'cant_remove_yourself';
  end if;
  perform private.take_out(p_group_id, p_user_id);
  insert into private.removed_members (group_id, user_id) values (p_group_id, p_user_id)
  on conflict do nothing;
  -- They may still have the link. get_invite makes a new one.
  delete from public.invites where group_id = p_group_id;
end;
$$;

create function public.removed_members(p_group_id uuid) returns table (user_id uuid, name text)
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_owner(p_group_id);
  return query
    select p.id, p.name
    from private.removed_members r join public.profiles p on p.id = r.user_id
    where r.group_id = p_group_id order by p.name, p.id;
end;
$$;

-- They still need a new invite to come back.
create function public.allow_back(p_group_id uuid, p_user_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_owner(p_group_id);
  delete from private.removed_members r
  where r.group_id = p_group_id and r.user_id = p_user_id;
end;
$$;

-- Same as before, plus: refuses someone the owner has removed.
create or replace function public.join_group(p_code text) returns uuid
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
  if exists (
    select 1 from private.removed_members where group_id = v_group and user_id = v_user
  ) then
    raise exception 'removed_from_group';
  end if;

  insert into public.memberships (group_id, user_id) values (v_group, v_user)
  on conflict do nothing;
  return v_group;
end;
$$;

-- Filtering --------------------------------------------------------------------

-- Regular expressions matched against whole words, ignoring case, accents and common
-- number-for-letter swaps. Kept short on purpose: this is for slurs, sexual violence and
-- threats, not swearing. Words that are also names or ordinary words are left out.
create table private.blocked_words (pattern text primary key);
insert into private.blocked_words (pattern) values
  ('n+i+gg+e+r+s?'), ('n+i+g+g+a+[sz]?'), ('f+a+g+o+t+s?'), ('fags'), ('kikes'), ('wetbacks?'),
  ('chinks?'), ('gooks?'), ('ragheads?'), ('towelheads?'), ('sandniggers?'), ('trann(y|ies)'),
  ('shemales?'), ('retards?'), ('retarded'),
  ('(child|kiddie|kiddy) porn(ography)?'), ('revenge porn'), ('gang ?rap(e|es|ed|ing)'),
  ('rap(e|ing) (you|u|her|him|them)'), ('rape (your|ur) \w+'),
  ('kys'), ('kill (yourself|urself|yourselves)'),
  ('i( a)?( ?m| will| ?ll)?( gonna| going to)? (kill|murder|shoot|stab) (you|u|her|him|them)'),
  ('(should|deserves? to) (die|be (killed|raped|shot))');

create function private.is_blocked_text(p_text text) returns boolean
language plpgsql stable set search_path = '' as $$
declare
  v_plain text;
begin
  -- Separate accents from their letters, then drop them and any invisible characters.
  v_plain := lower(regexp_replace(
    normalize(coalesce(p_text, ''), NFKD), '[\u0300-\u036f\u00ad\u200b-\u200f\u2060\ufeff]', '', 'g'
  ));
  v_plain := regexp_replace(v_plain, '[^[:alnum:]@$!]+', ' ', 'g');
  return exists (
    select 1 from private.blocked_words w
    where v_plain ~ ('\m(' || w.pattern || ')\M')
      or translate(v_plain, '013457@$!', 'oieastasi') ~ ('\m(' || w.pattern || ')\M')
  );
end;
$$;

-- The arguments are the columns to check.
create function private.check_words() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_column text;
begin
  foreach v_column in array tg_argv loop
    if private.is_blocked_text(to_jsonb(new) ->> v_column) then
      raise exception 'blocked_words';
    end if;
  end loop;
  return new;
end;
$$;
create trigger check_words before insert on public.ideas
  for each row execute function private.check_words('title', 'place', 'details');
create trigger check_words before insert or update of name on public.profiles
  for each row execute function private.check_words('name');
create trigger check_words before insert or update of name on public.groups
  for each row execute function private.check_words('name');

-- Reports --------------------------------------------------------------------

create table private.reports (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  -- Exactly one of these. Not a foreign key, so reports of a withdrawn idea stay grouped.
  idea_id uuid,
  member_id uuid references public.profiles (id) on delete set null,
  was_plan boolean not null default false,
  group_id uuid references public.groups (id) on delete set null,
  -- What it said when it was reported: the idea's text, or the member's name.
  content text not null,
  reason text not null
    check (reason in ('abuse', 'threat', 'sexual', 'hate', 'spam', 'other')),
  note text not null check (char_length(note) <= 1000),
  -- Kept so that withdrawing an idea doesn't avoid a ban. Erased when the report is dealt
  -- with, and after 14 days at the latest. Empty if the idea was already a plan, or its
  -- poster had left.
  poster_id uuid references public.profiles (id) on delete set null,
  reporter_id uuid references public.profiles (id) on delete set null,
  resolved_at timestamptz,
  action text check (action in ('dismiss', 'remove', 'ban'))
);
create index reports_idea_id_idx on private.reports (idea_id);
create index reports_member_id_idx on private.reports (member_id);
create index reports_group_id_idx on private.reports (group_id);
create index reports_poster_id_idx on private.reports (poster_id);
create index reports_reporter_id_idx on private.reports (reporter_id);

-- Whoever reports an idea stops seeing it.
create table private.hidden_ideas (
  idea_id uuid not null references public.ideas (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  primary key (idea_id, user_id)
);
create index hidden_ideas_user_id_idx on private.hidden_ideas (user_id);

create function private.is_hidden(p_idea_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from private.hidden_ideas
    where idea_id = p_idea_id and user_id = (select auth.uid())
  );
$$;

alter policy "read open ideas and plans in own groups" on public.ideas
  using (
    private.is_member(group_id)
    and not private.is_hidden(id)
    and (
      expires_at > now()
      or exists (select 1 from public.plans p where p.idea_id = ideas.id)
    )
  );
alter policy "read plans of own groups" on public.plans
  using (private.is_member(group_id) and not private.is_hidden(idea_id));

create function private.limit_reports(p_user_id uuid) returns void
language plpgsql set search_path = '' as $$
begin
  if (
    select count(*) from private.reports
    where reporter_id = p_user_id and created_at > now() - interval '1 day'
  ) >= 20 then
    raise exception 'too_many_reports';
  end if;
end;
$$;

-- Returns nothing, and does the same whether or not the poster is still on record.
create function public.report_idea(p_idea_id uuid, p_reason text, p_note text default '')
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
  v_group uuid;
  v_idea public.ideas;
  v_planned boolean;
begin
  select group_id into v_group from public.ideas where id = p_idea_id;
  perform 1 from public.groups where id = v_group for share;
  -- Waits for an answer in progress, which may be about to make the plan.
  select * into v_idea from public.ideas where id = p_idea_id for update;
  v_planned := exists (select 1 from public.plans where idea_id = p_idea_id);

  -- The same error whether the idea is gone, already reported or not theirs to see.
  if v_idea.id is null or not private.is_member(v_group) or private.is_hidden(p_idea_id)
    or not (v_planned or v_idea.expires_at > now())
  then
    raise exception 'nothing_to_report';
  end if;
  if exists (
    select 1 from private.idea_authors where idea_id = p_idea_id and user_id = v_user
  ) then
    raise exception 'own_idea';
  end if;
  perform private.limit_reports(v_user);

  insert into private.reports
    (idea_id, was_plan, group_id, content, reason, note, reporter_id, poster_id)
  values (
    p_idea_id, v_planned, v_group,
    concat_ws(E'\n', v_idea.title, nullif(v_idea.place, ''), nullif(v_idea.details, '')),
    p_reason, btrim(coalesce(p_note, '')), v_user,
    (select user_id from private.idea_authors where idea_id = p_idea_id)
  );
  insert into private.hidden_ideas (idea_id, user_id) values (p_idea_id, v_user);
  -- They can't see it any more, so don't count them towards a plan.
  delete from private.responses where idea_id = p_idea_id and user_id = v_user;
end;
$$;

create function public.report_member(
  p_group_id uuid, p_user_id uuid, p_reason text, p_note text default ''
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
  v_name text;
begin
  select p.name into v_name
  from public.memberships m join public.profiles p on p.id = m.user_id
  where m.group_id = p_group_id and m.user_id = p_user_id;
  if v_name is null or p_user_id = v_user or not private.is_member(p_group_id) then
    raise exception 'nothing_to_report';
  end if;
  perform private.limit_reports(v_user);
  insert into private.reports (member_id, group_id, content, reason, note, reporter_id)
  values (p_user_id, p_group_id, v_name, p_reason, btrim(coalesce(p_note, '')), v_user);
end;
$$;

-- Dealing with reports, from the Supabase dashboard ----------------------------

-- Leaves out the poster and the reporter, and gives only the date.
create view private.open_reports as
  select
    id,
    created_at::date as reported_on,
    case when idea_id is null then 'member' when was_plan then 'plan' else 'idea' end as kind,
    content, reason, note
  from private.reports
  where resolved_at is null
  order by created_at;

-- p_action is 'dismiss', 'remove' (the idea or plan) or 'ban' (also removes the idea).
-- Says what it did, never who it did it to.
create function private.resolve_report(p_report_id uuid, p_action text) returns text
language plpgsql set search_path = '' as $$
declare
  v_report private.reports;
  v_target uuid;
begin
  if p_action is null or p_action not in ('dismiss', 'remove', 'ban') then
    raise exception 'The action must be dismiss, remove or ban.';
  end if;
  select * into v_report from private.reports where id = p_report_id and resolved_at is null;
  if not found then
    raise exception 'No open report has that id.';
  end if;

  if v_report.idea_id is null then
    if p_action = 'remove' then
      raise exception 'This report is about a member. Dismiss it, or ban them.';
    end if;
    v_target := v_report.member_id;
  else
    select poster_id into v_target from private.reports
    where idea_id = v_report.idea_id and poster_id is not null limit 1;
  end if;

  if p_action <> 'dismiss' and v_report.idea_id is not null then
    -- Group first, then idea: the same order as everywhere else.
    perform 1 from public.groups where id = v_report.group_id for share;
    delete from public.ideas where id = v_report.idea_id;
  end if;
  if p_action = 'ban' and v_target is not null then
    perform private.ban(v_target);
    -- A banned owner would leave a group nobody can manage. Safe here, because a report
    -- about a member names them; for an idea's poster it would give them away.
    if v_report.idea_id is null and exists (
      select 1 from public.groups where id = v_report.group_id and owner_id = v_target
    ) then
      perform private.take_out(v_report.group_id, v_target);
    end if;
  end if;

  -- Other reports of the same idea are settled too, unless this one was dismissed.
  update private.reports
  set resolved_at = now(), action = p_action, poster_id = null
  where resolved_at is null
    and (id = p_report_id or (p_action <> 'dismiss' and idea_id = v_report.idea_id));

  return case
    when p_action = 'dismiss' then 'Dismissed.'
    when p_action = 'remove' then 'Removed.'
    when v_target is null and v_report.idea_id is null then 'That account no longer exists.'
    when v_target is null then 'Removed. The poster is no longer on record, so nobody was banned.'
    when v_report.idea_id is null then 'Banned.'
    else 'Removed, and the poster is banned.'
  end;
end;
$$;

create function private.forget_old_reports() returns void
language sql set search_path = '' as $$
  update private.reports set poster_id = null
  where poster_id is not null and created_at < now() - interval '14 days';
  delete from private.reports where resolved_at < now() - interval '30 days';
$$;
select cron.schedule('forget-old-reports', '27 * * * *', 'select private.forget_old_reports()');

-- Emailing whoever runs Tacet. No row means don't send, as in local development. The key
-- is in Supabase Vault, under the name resend_api_key.
create table private.report_email (
  only_row boolean primary key default true check (only_row),
  url text not null default 'https://api.resend.com/emails',
  sender text not null,
  recipient text not null
);

-- Says only that something is waiting, because email isn't private.
create function private.send_report_email() returns void
language plpgsql set search_path = '' as $$
begin
  perform net.http_post(
    url := e.url,
    body := jsonb_build_object(
      'from', e.sender,
      'to', jsonb_build_array(e.recipient),
      'subject', 'A Tacet report is waiting',
      'text', 'Someone has reported something in Tacet. Open the Supabase dashboard to deal with it within 24 hours.'
    ),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || s.decrypted_secret
    ),
    timeout_milliseconds := 15000
  )
  from private.report_email e
  join vault.decrypted_secrets s on s.name = 'resend_api_key';
exception when others then
  -- An email problem must never stop someone reporting.
  raise warning 'report email failed: %', sqlerrm;
end;
$$;

create function private.on_report() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform private.send_report_email();
  return null;
end;
$$;
create trigger email_report after insert on private.reports
  for each row execute function private.on_report();

-- A daily reminder, in case the first email got lost.
select cron.schedule('remind-about-reports', '0 13 * * *',
  'select private.send_report_email() where exists (select 1 from private.open_reports)');

-- Same as before, except for people who reported the idea.
create or replace function private.on_plan_made() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform private.notify(
    array(
      select m.user_id from public.memberships m
      where m.group_id = new.group_id and not exists (
        select 1 from private.hidden_ideas h
        where h.idea_id = new.idea_id and h.user_id = m.user_id
      )
    ),
    'plan', new.group_id,
    (select format('It’s on: “%s”. See when, and who’s going.', title)
     from public.ideas where id = new.idea_id)
  );
  return null;
end;
$$;

-- Access -----------------------------------------------------------------------

alter table private.bans enable row level security;
alter table private.removed_members enable row level security;
alter table private.blocked_words enable row level security;
alter table private.reports enable row level security;
alter table private.hidden_ideas enable row level security;
alter table private.report_email enable row level security;
revoke all on private.bans, private.removed_members, private.blocked_words, private.reports,
  private.hidden_ideas, private.report_email, private.open_reports
  from public, anon, authenticated;

revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function
  private.is_member(uuid), private.shares_group_with(uuid), private.is_hidden(uuid)
  to authenticated;

revoke execute on function
  public.am_i_banned(), public.remove_member(uuid, uuid), public.removed_members(uuid),
  public.allow_back(uuid, uuid), public.report_idea(uuid, text, text),
  public.report_member(uuid, uuid, text, text)
  from public, anon;
grant execute on function
  public.am_i_banned(), public.remove_member(uuid, uuid), public.removed_members(uuid),
  public.allow_back(uuid, uuid), public.report_idea(uuid, text, text),
  public.report_member(uuid, uuid, text, text)
  to authenticated;
