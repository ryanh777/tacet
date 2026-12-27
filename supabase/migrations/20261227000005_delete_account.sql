-- Step 6: deleting an account.
--
-- The same as leaving every group, then removing the person. Their ideas stay, no longer
-- linked to anyone: ideas vanishing with an account would show who had posted them.

create function public.delete_account() returns void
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
    perform public.leave_group(v_group);
  end loop;

  delete from private.push_tickets
  where token in (select token from private.push_tokens where user_id = v_user);

  -- Everything else about them is removed with this row.
  delete from auth.users where id = v_user;
end;
$$;

revoke execute on function public.delete_account() from public, anon;
grant execute on function public.delete_account() to authenticated;
