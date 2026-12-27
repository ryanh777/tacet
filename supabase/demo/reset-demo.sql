-- Sets up, or resets, the demo account that Apple's reviewer signs in with.
--
-- First, in the hosted project under Authentication > Users, use "Add user" to create these
-- three users with "Auto Confirm User" on:
--   reviewer@tacetplans.com    a long random password; enter it in App Store Connect too
--   demo-alex@tacetplans.com   any long random password; nobody signs in as these two
--   demo-sam@tacetplans.com
-- Never put a password in this file.
--
-- Then run this whole file in the SQL Editor. Run it again before each review: it deletes the
-- Demo group and makes a fresh one, with dates that are still ahead. If the reviewer deleted
-- the account, create it again first.

do $$
declare
  v_reviewer uuid := (select id from auth.users where email = 'reviewer@tacetplans.com');
  v_alex uuid := (select id from auth.users where email = 'demo-alex@tacetplans.com');
  v_sam uuid := (select id from auth.users where email = 'demo-sam@tacetplans.com');
  v_group uuid;
  v_code text;
  v_idea uuid;
begin
  if v_reviewer is null or v_alex is null or v_sam is null then
    raise exception 'Create the three demo users first. See the top of this file.';
  end if;

  -- Only these three accounts' own Demo groups. Alex or Sam owns it if the reviewer left.
  delete from public.groups where name = 'Demo' and owner_id in (v_reviewer, v_alex, v_sam);

  -- Everything below goes through the app's own functions, acting as each person in turn.
  perform set_config('request.jwt.claims', json_build_object('sub', v_alex)::text, true);
  perform public.set_name('Alex');
  perform set_config('request.jwt.claims', json_build_object('sub', v_sam)::text, true);
  perform public.set_name('Sam');
  perform set_config('request.jwt.claims', json_build_object('sub', v_reviewer)::text, true);
  perform public.set_name('Reviewer');

  -- The reviewer owns the group, so they see everything an owner can do.
  v_group := public.create_group('Demo');
  select code into v_code from public.get_invite(v_group);
  perform set_config('request.jwt.claims', json_build_object('sub', v_sam)::text, true);
  perform public.join_group(v_code);
  perform set_config('request.jwt.claims', json_build_object('sub', v_alex)::text, true);
  perform public.join_group(v_code);

  -- A plan that already formed: Alex posted, Sam and the reviewer said yes.
  perform set_config('request.jwt.claims', json_build_object('sub', v_alex)::text, true);
  v_idea := public.post_idea(
    v_group, 'Picnic in the park', array[date_trunc('hour', now()) + interval '35 days'],
    'Bring something to share', 'The big oak tree', 3
  );
  perform set_config('request.jwt.claims', json_build_object('sub', v_sam)::text, true);
  perform public.respond(v_idea, array(select id from public.time_slots where idea_id = v_idea));
  perform set_config('request.jwt.claims', json_build_object('sub', v_reviewer)::text, true);
  perform public.respond(v_idea, array(select id from public.time_slots where idea_id = v_idea));

  -- An open idea one yes short, so the reviewer's "I'd go" turns it into a plan.
  perform set_config('request.jwt.claims', json_build_object('sub', v_alex)::text, true);
  v_idea := public.post_idea(
    v_group, 'Bowling night', array[date_trunc('hour', now()) + interval '42 days'],
    'Shoes included', 'Main Street Lanes', 3
  );
  perform set_config('request.jwt.claims', json_build_object('sub', v_sam)::text, true);
  perform public.respond(v_idea, array(select id from public.time_slots where idea_id = v_idea));
end;
$$;
