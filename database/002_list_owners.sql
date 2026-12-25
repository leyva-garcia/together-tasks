-- Run once in the SQL Editor of a project created before list owners existed.
-- Safe to run again. The previous version of the app keeps working afterwards.
begin;
alter table public.groups add column if not exists created_by uuid references auth.users(id) on delete set null;

-- Creating a list saves the list and its first member in one transaction, so
-- both rows carry the same transaction id (xmin). Lists without exactly one match
-- stay ownerless; the query at the end shows them.
update public.groups g set created_by=(
 select m.user_id from public.group_members m where m.group_id=g.id and m.xmin=g.xmin
) where g.created_by is null and 1=(
 select count(*) from public.group_members m where m.group_id=g.id and m.xmin=g.xmin
);

create or replace function public.create_task_group(group_name text) returns uuid
language plpgsql security definer set search_path='' as $$
declare gid uuid;
begin
 if auth.uid() is null then raise exception 'Sign in first'; end if;
 insert into public.groups(name,created_by) values(trim(group_name),auth.uid()) returning id into gid;
 insert into public.group_members(group_id,user_id) values(gid,auth.uid());
 return gid;
end; $$;
-- The row lock makes joining wait for a code change, then check the new code.
create or replace function public.join_task_group(code text) returns uuid
language plpgsql security definer set search_path='' as $$
declare gid uuid;
begin
 if auth.uid() is null then raise exception 'Sign in first'; end if;
 select id into gid from public.groups where invite_code=lower(trim(code)) for share;
 if gid is null then raise exception 'Invalid invitation code'; end if;
 insert into public.group_members(group_id,user_id) values(gid,auth.uid()) on conflict do nothing;
 return gid;
end; $$;
create or replace function public.list_task_group_members(gid uuid)
returns table(user_id uuid,name text,email text,is_owner boolean)
language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select 1 from public.groups g where g.id=gid and g.created_by=auth.uid()) then
  raise exception 'Only the list owner can do this';
 end if;
 return query select u.id,coalesce(u.raw_user_meta_data->>'full_name',u.raw_user_meta_data->>'name',''),
  coalesce(u.email::text,''),u.id=auth.uid()
 from public.group_members m join auth.users u on u.id=m.user_id
 where m.group_id=gid order by 4 desc,2,3;
end; $$;
create or replace function public.rotate_task_group_code(gid uuid) returns text
language plpgsql security definer set search_path='' as $$
declare new_code text;
begin
 update public.groups g set invite_code=replace(gen_random_uuid()::text,'-','')
 where g.id=gid and g.created_by=auth.uid() returning g.invite_code into new_code;
 if new_code is null then raise exception 'Only the list owner can do this'; end if;
 return new_code;
end; $$;
-- Removing someone also changes the code, because they have already seen the old one.
create or replace function public.remove_task_group_member(gid uuid,member uuid) returns text
language plpgsql security definer set search_path='' as $$
declare new_code text;
begin
 if member=auth.uid() then raise exception 'The owner cannot be removed'; end if;
 new_code:=public.rotate_task_group_code(gid);
 delete from public.group_members m where m.group_id=gid and m.user_id=member;
 return new_code;
end; $$;
revoke all on function public.list_task_group_members(uuid),public.rotate_task_group_code(uuid),public.remove_task_group_member(uuid,uuid) from public,anon;
grant execute on function public.list_task_group_members(uuid),public.rotate_task_group_code(uuid),public.remove_task_group_member(uuid,uuid) to authenticated;
commit;

-- Lists that still need an owner. No rows means every list has one.
select id,name,created_at from public.groups where created_by is null;
