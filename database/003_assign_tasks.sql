-- Run once in the SQL Editor. Lets list members change who a task is assigned to.
-- The existing tasks_update policy still limits this to members of the list.
grant update(assignee) on public.tasks to authenticated;
