-- Lets a signed-in person delete their own account, and nobody else's. The website and the phone app call it as
-- /rest/v1/rpc/delete_account. Safe to run more than once.
create or replace function public.delete_account() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  delete from auth.users where id = auth.uid();
end $$;
revoke all on function public.delete_account() from public, anon;
grant usage on schema public to authenticated;
grant execute on function public.delete_account() to authenticated;
