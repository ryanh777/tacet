-- Ideas that expire without becoming a plan are already hidden from everyone. This deletes
-- them, and with them the private record of who posted and answered.

create function private.forget_expired_ideas() returns void
language sql set search_path = '' as $$
  delete from public.ideas i
  where i.expires_at < now() - interval '1 day'
    and not exists (select 1 from public.plans p where p.idea_id = i.id);
$$;
revoke execute on function private.forget_expired_ideas() from public, anon, authenticated;

select cron.schedule('forget-expired-ideas', '17 * * * *', 'select private.forget_expired_ideas()');
