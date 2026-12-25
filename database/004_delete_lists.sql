-- Run once in the SQL Editor, after 002_list_owners.sql. Safe to run again.
-- Lets the owner permanently delete a list. Its tasks and memberships go with it.
begin;
create or replace function public.delete_task_group(gid uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 delete from public.groups g where g.id=gid and g.created_by=auth.uid();
 if not found then raise exception 'Only the list owner can do this'; end if;
end; $$;
revoke all on function public.delete_task_group(uuid) from public,anon;
grant execute on function public.delete_task_group(uuid) to authenticated;
commit;
