-- Run once in a NEW Supabase project SQL Editor.
begin;
create table public.groups (
 id uuid primary key default gen_random_uuid(),
 name text not null check (char_length(trim(name)) between 1 and 80),
 invite_code text not null unique default replace(gen_random_uuid()::text,'-',''),
 created_at timestamptz not null default now()
);
create table public.group_members (
 group_id uuid not null references public.groups(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 primary key(group_id,user_id)
);
create index group_members_user_id on public.group_members(user_id);
create table public.tasks (
 id uuid primary key default gen_random_uuid(),
 group_id uuid not null references public.groups(id) on delete cascade,
 title text not null check(char_length(trim(title)) between 1 and 240),
 assignee text not null default '' check(char_length(assignee)<=60),
 done boolean not null default false,
 created_at timestamptz not null default now(),
 removed_at timestamptz
);
create index tasks_group_id on public.tasks(group_id);
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.tasks enable row level security;
revoke all on public.groups,public.group_members,public.tasks from anon,authenticated;
grant select on public.group_members, public.groups, public.tasks to authenticated;
grant insert(group_id,title,assignee,done), update(done,removed_at) on public.tasks to authenticated;
create policy own_memberships on public.group_members for select to authenticated using (user_id=auth.uid());
create policy groups_for_members on public.groups for select to authenticated using (
 exists(select 1 from public.group_members m where m.group_id=groups.id and m.user_id=auth.uid())
);
create policy tasks_read on public.tasks for select to authenticated using (
 exists(select 1 from public.group_members m where m.group_id=tasks.group_id and m.user_id=auth.uid())
);
create policy tasks_add on public.tasks for insert to authenticated with check (
 exists(select 1 from public.group_members m where m.group_id=tasks.group_id and m.user_id=auth.uid())
);
create policy tasks_update on public.tasks for update to authenticated using (
 exists(select 1 from public.group_members m where m.group_id=tasks.group_id and m.user_id=auth.uid())
) with check (
 exists(select 1 from public.group_members m where m.group_id=tasks.group_id and m.user_id=auth.uid())
);
create function public.create_task_group(group_name text) returns uuid
language plpgsql security definer set search_path='' as $$
declare gid uuid;
begin
 if auth.uid() is null then raise exception 'Sign in first'; end if;
 insert into public.groups(name) values(trim(group_name)) returning id into gid;
 insert into public.group_members(group_id,user_id) values(gid,auth.uid());
 return gid;
end; $$;
create function public.join_task_group(code text) returns uuid
language plpgsql security definer set search_path='' as $$
declare gid uuid;
begin
 if auth.uid() is null then raise exception 'Sign in first'; end if;
 select id into gid from public.groups where invite_code=lower(trim(code));
 if gid is null then raise exception 'Invalid invitation code'; end if;
 insert into public.group_members(group_id,user_id) values(gid,auth.uid()) on conflict do nothing;
 return gid;
end; $$;
revoke all on function public.create_task_group(text),public.join_task_group(text) from public,anon;
grant execute on function public.create_task_group(text),public.join_task_group(text) to authenticated;
alter publication supabase_realtime add table public.tasks;
commit;
