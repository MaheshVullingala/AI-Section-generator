-- Imagio: team roles, design approvers, team workspaces and sharing (2026-12-16).
--
-- Run once, after 20261212000000_imagio_schema.sql, as the postgres user (or paste it into the
-- Supabase SQL editor):
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/20261216000000_team_roles_workspaces.sql
--
-- Safe to run before the matching app version is deployed: admins keep full access, and the
-- older app keeps working (projects it creates simply land in the creator's Personal space).
--
-- Roles
--   admin      everything, including the Admin page, budgets and members. No budget limit.
--   designer   Web Designer: projects, AI design, studios, review. No admin controls. $10/month.
--   developer  Web Developer: same as designer. $10/month.
--   user       fills approved templates only. $10/month.
--   user_roles.can_approve lets a designer or developer approve designs as templates (any
--   workspace). Admins can always approve.
--
-- Workspaces
--   Admins create workspaces (Web Design, Web Dev, ...) and add people. A project belongs to one
--   workspace, and every member there can open and edit it; its sections follow the project.
--   A project with no workspace is Personal: only its creator (and admins) see it.
--   Projects can also be shared with a person as viewer or editor. A user's filled templates
--   stay private until they share them the same way.

begin;

-- ---------------------------------------------------------------- roles

insert into section_gen.role_allowances (role, monthly_usd, description) values
  ('designer', 10, 'Web Designer: builds sections with AI and works on projects; no admin controls'),
  ('developer', 10, 'Web Developer: builds sections with AI and works on projects; no admin controls')
on conflict (role) do nothing;

alter table section_gen.user_roles add column if not exists can_approve boolean not null default false;

create or replace function section_gen.my_role() returns text
language sql stable security definer set search_path = '' as $$
  select case when section_gen.is_member()
    then coalesce((select r.role from section_gen.user_roles r where r.email = section_gen.my_email()), 'user')
  end;
$$;

-- Admins, designers and developers: everyone who builds with AI and works on projects.
create or replace function section_gen.is_maker() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(section_gen.my_role() in ('admin', 'designer', 'developer'), false);
$$;

-- Who can approve designs as templates: admins, and makers with the Can approve switch.
create or replace function section_gen.can_approve() returns boolean
language sql stable security definer set search_path = '' as $$
  select section_gen.is_member() and exists (
    select 1 from section_gen.user_roles r
    where r.email = section_gen.my_email()
      and (r.role = 'admin' or (r.role in ('designer', 'developer') and r.can_approve))
  );
$$;

-- ---------------------------------------------------------------- workspaces

create table if not exists section_gen.workspaces (
  id text primary key,
  name text not null check (length(trim(name)) between 1 and 60),
  created_by text,
  created_at timestamptz not null default now()
);
create unique index if not exists workspaces_name_unique on section_gen.workspaces (lower(name));

create table if not exists section_gen.workspace_members (
  workspace_id text not null references section_gen.workspaces(id) on delete cascade,
  email text not null check (email = lower(email)),
  added_at timestamptz not null default now(),
  primary key (workspace_id, email)
);
create index if not exists workspace_members_email on section_gen.workspace_members (email);

-- null = Personal (only the creator and admins see it).
alter table section_gen.projects add column if not exists workspace_id text references section_gen.workspaces(id) on delete set null;
create index if not exists projects_workspace on section_gen.projects (workspace_id);

create table if not exists section_gen.project_shares (
  project_id text not null references section_gen.projects(id) on delete cascade,
  email text not null check (email = lower(email)),
  access text not null check (access in ('view', 'edit')),
  shared_by text,
  created_at timestamptz not null default now(),
  primary key (project_id, email)
);
create index if not exists project_shares_email on section_gen.project_shares (email);

create table if not exists section_gen.fill_shares (
  fill_id text not null references section_gen.fills(id) on delete cascade,
  email text not null check (email = lower(email)),
  access text not null check (access in ('view', 'edit')),
  shared_by text,
  created_at timestamptz not null default now(),
  primary key (fill_id, email)
);
create index if not exists fill_shares_email on section_gen.fill_shares (email);

create or replace function section_gen.in_workspace(p_workspace text) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_workspace is not null and exists (
    select 1 from section_gen.workspace_members m where m.workspace_id = p_workspace and m.email = section_gen.my_email()
  );
$$;

-- What the signed-in person may do with a project: 'edit', 'view' or null (nothing).
create or replace function section_gen.project_access(p_id text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  p record;
  shared text;
begin
  if not section_gen.is_maker() then
    return null;
  end if;
  if section_gen.is_admin() then
    return 'edit';
  end if;
  select pr.created_by, pr.workspace_id into p from section_gen.projects pr where pr.id = p_id;
  if not found then
    return null;
  end if;
  if p.created_by = auth.uid() or section_gen.in_workspace(p.workspace_id) then
    return 'edit';
  end if;
  select s.access into shared from section_gen.project_shares s where s.project_id = p_id and s.email = section_gen.my_email();
  if shared is not null then
    return shared;
  end if;
  -- Approvers review work from every workspace, so they can open a project with a section in review.
  if section_gen.can_approve() and exists (
    select 1 from section_gen.sections s where s.project_id = p_id and jsonb_typeof(s.data -> 'review') = 'object'
  ) then
    return 'view';
  end if;
  return null;
end;
$$;

-- What the signed-in person may do with a filled template: 'edit', 'view' or null.
create or replace function section_gen.fill_access(p_id text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  owner uuid;
  shared text;
begin
  if not section_gen.is_member() then
    return null;
  end if;
  select f.created_by into owner from section_gen.fills f where f.id = p_id;
  if not found then
    return null;
  end if;
  if owner = auth.uid() or section_gen.is_admin() then
    return 'edit';
  end if;
  select s.access into shared from section_gen.fill_shares s where s.fill_id = p_id and s.email = section_gen.my_email();
  return shared;
end;
$$;

-- Computed columns for the API: select("data, access:project_my_access") on projects, and
-- select("data, access:fill_my_access") on fills, return the row with your access level.
create or replace function section_gen.project_my_access(section_gen.projects) returns text
language sql stable set search_path = '' as $$
  select section_gen.project_access($1.id);
$$;
create or replace function section_gen.fill_my_access(section_gen.fills) returns text
language sql stable set search_path = '' as $$
  select section_gen.fill_access($1.id);
$$;

-- Who the signed-in person can share with: everyone with a role, for the Share dialog.
create or replace function section_gen.team_people() returns table(email text, role text)
language sql stable security definer set search_path = '' as $$
  select r.email, r.role from section_gen.user_roles r
  where section_gen.is_member()
  order by r.email;
$$;

-- Everything the app needs to know about the signed-in person, in one call.
create or replace function section_gen.my_profile() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when section_gen.is_member() then jsonb_build_object(
    'email', section_gen.my_email(),
    'role', section_gen.my_role(),
    'is_admin', section_gen.is_admin(),
    'is_maker', section_gen.is_maker(),
    'can_approve', section_gen.can_approve(),
    'workspaces', coalesce((
      select jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name) order by lower(w.name))
      from section_gen.workspaces w
      where section_gen.is_admin() or section_gen.in_workspace(w.id)
    ), '[]'::jsonb)
  ) end;
$$;

-- Owners never change on update, so an editor can't take over someone else's project or fill.
create or replace function section_gen.keep_owner() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.created_by := old.created_by;
  return new;
end;
$$;
drop trigger if exists projects_keep_owner on section_gen.projects;
create trigger projects_keep_owner before update on section_gen.projects for each row execute function section_gen.keep_owner();
drop trigger if exists fills_keep_owner on section_gen.fills;
create trigger fills_keep_owner before update on section_gen.fills for each row execute function section_gen.keep_owner();

-- ---------------------------------------------------------------- row level security

alter table section_gen.workspaces enable row level security;
alter table section_gen.workspace_members enable row level security;
alter table section_gen.project_shares enable row level security;
alter table section_gen.fill_shares enable row level security;

drop policy if exists "makers read workspaces" on section_gen.workspaces;
create policy "makers read workspaces" on section_gen.workspaces for select to authenticated using ((select section_gen.is_maker()));
drop policy if exists "admins manage workspaces" on section_gen.workspaces;
create policy "admins manage workspaces" on section_gen.workspaces for all to authenticated
  using ((select section_gen.is_admin())) with check ((select section_gen.is_admin()));

drop policy if exists "makers read workspace members" on section_gen.workspace_members;
create policy "makers read workspace members" on section_gen.workspace_members for select to authenticated using ((select section_gen.is_maker()));
drop policy if exists "admins manage workspace members" on section_gen.workspace_members;
create policy "admins manage workspace members" on section_gen.workspace_members for all to authenticated
  using ((select section_gen.is_admin())) with check ((select section_gen.is_admin()));

-- Projects
drop policy if exists "admins manage projects" on section_gen.projects;
drop policy if exists "read projects you can access" on section_gen.projects;
drop policy if exists "makers add projects" on section_gen.projects;
drop policy if exists "editors update projects" on section_gen.projects;
drop policy if exists "owners delete projects" on section_gen.projects;
create policy "read projects you can access" on section_gen.projects for select to authenticated
  using (section_gen.project_access(id) is not null);
-- Upserts run this check on every save, so editors of an existing project pass it too.
create policy "makers add projects" on section_gen.projects for insert to authenticated
  with check (
    (select section_gen.is_maker()) and created_by = (select auth.uid())
    and (workspace_id is null or section_gen.in_workspace(workspace_id) or (select section_gen.is_admin())
         or section_gen.project_access(id) = 'edit')
  );
create policy "editors update projects" on section_gen.projects for update to authenticated
  using (section_gen.project_access(id) = 'edit')
  with check (workspace_id is null or section_gen.in_workspace(workspace_id) or (select section_gen.is_admin())
              or section_gen.project_access(id) = 'edit');
create policy "owners delete projects" on section_gen.projects for delete to authenticated
  using ((select section_gen.is_admin()) or ((select section_gen.is_maker()) and (created_by = (select auth.uid()) or section_gen.in_workspace(workspace_id))));

-- Sections follow their project. Approvers can also open and update sections in review.
drop policy if exists "admins manage sections" on section_gen.sections;
drop policy if exists "read sections you can access" on section_gen.sections;
drop policy if exists "editors add sections" on section_gen.sections;
drop policy if exists "editors update sections" on section_gen.sections;
drop policy if exists "editors delete sections" on section_gen.sections;
create policy "read sections you can access" on section_gen.sections for select to authenticated
  using (section_gen.project_access(project_id) is not null
         or ((select section_gen.can_approve()) and jsonb_typeof(data -> 'review') = 'object'));
create policy "editors add sections" on section_gen.sections for insert to authenticated
  with check (section_gen.project_access(project_id) = 'edit'
              or ((select section_gen.can_approve()) and jsonb_typeof(data -> 'review') = 'object'));
create policy "editors update sections" on section_gen.sections for update to authenticated
  using (section_gen.project_access(project_id) = 'edit'
         or ((select section_gen.can_approve()) and jsonb_typeof(data -> 'review') = 'object'))
  with check (section_gen.project_access(project_id) = 'edit'
              or ((select section_gen.can_approve()) and jsonb_typeof(data -> 'review') = 'object'));
create policy "editors delete sections" on section_gen.sections for delete to authenticated
  using (section_gen.project_access(project_id) = 'edit');

drop policy if exists "read project shares" on section_gen.project_shares;
drop policy if exists "editors manage project shares" on section_gen.project_shares;
create policy "read project shares" on section_gen.project_shares for select to authenticated
  using (section_gen.project_access(project_id) is not null);
create policy "editors manage project shares" on section_gen.project_shares for all to authenticated
  using (section_gen.project_access(project_id) = 'edit')
  with check (section_gen.project_access(project_id) = 'edit');

-- Templates: every maker sees all of them (also retired); approvers publish and retire.
drop policy if exists "admins manage templates" on section_gen.templates;
drop policy if exists "makers read templates" on section_gen.templates;
drop policy if exists "approvers manage templates" on section_gen.templates;
create policy "makers read templates" on section_gen.templates for select to authenticated
  using ((select section_gen.is_maker()));
create policy "approvers manage templates" on section_gen.templates for all to authenticated
  using ((select section_gen.can_approve())) with check ((select section_gen.can_approve()));

-- Fills: private to their owner (and admins) until shared.
drop policy if exists "own or admin read fills" on section_gen.fills;
drop policy if exists "own or admin update fills" on section_gen.fills;
drop policy if exists "own or admin delete fills" on section_gen.fills;
drop policy if exists "read fills you can access" on section_gen.fills;
drop policy if exists "editors update fills" on section_gen.fills;
drop policy if exists "owners delete fills" on section_gen.fills;
create policy "read fills you can access" on section_gen.fills for select to authenticated
  using (section_gen.fill_access(id) is not null);
create policy "editors update fills" on section_gen.fills for update to authenticated
  using (section_gen.fill_access(id) = 'edit') with check (section_gen.fill_access(id) = 'edit');
create policy "owners delete fills" on section_gen.fills for delete to authenticated
  using ((select section_gen.is_member()) and (created_by = (select auth.uid()) or (select section_gen.is_admin())));
-- "members add own fills" (insert) stays as it was. Upserts by a share editor pass it, because
-- the proposed row carries their own id and keep_owner restores the real owner on update.

drop policy if exists "read fill shares" on section_gen.fill_shares;
drop policy if exists "owners manage fill shares" on section_gen.fill_shares;
create policy "read fill shares" on section_gen.fill_shares for select to authenticated
  using (email = section_gen.my_email() or section_gen.fill_access(fill_id) = 'edit');
create policy "owners manage fill shares" on section_gen.fill_shares for all to authenticated
  using (exists (select 1 from section_gen.fills f where f.id = fill_id and (f.created_by = (select auth.uid()) or (select section_gen.is_admin()))))
  with check (exists (select 1 from section_gen.fills f where f.id = fill_id and (f.created_by = (select auth.uid()) or (select section_gen.is_admin()))));

grant select, insert, update, delete on
  section_gen.workspaces, section_gen.workspace_members, section_gen.project_shares, section_gen.fill_shares
  to authenticated;
grant select, insert, update, delete on
  section_gen.workspaces, section_gen.workspace_members, section_gen.project_shares, section_gen.fill_shares
  to service_role;

revoke execute on function
  section_gen.my_role(), section_gen.is_maker(), section_gen.can_approve(), section_gen.in_workspace(text),
  section_gen.project_access(text), section_gen.fill_access(text), section_gen.team_people(), section_gen.my_profile(),
  section_gen.project_my_access(section_gen.projects), section_gen.fill_my_access(section_gen.fills)
  from public, anon;
grant execute on function
  section_gen.my_role(), section_gen.is_maker(), section_gen.can_approve(), section_gen.in_workspace(text),
  section_gen.project_access(text), section_gen.fill_access(text), section_gen.team_people(), section_gen.my_profile(),
  section_gen.project_my_access(section_gen.projects), section_gen.fill_my_access(section_gen.fills)
  to authenticated;

-- ---------------------------------------------------------------- starting data

insert into section_gen.workspaces (id, name, created_by) values
  ('ws_web_design', 'Web Design', 'setup'),
  ('ws_web_dev', 'Web Dev', 'setup')
on conflict (id) do nothing;

-- Existing projects (including Quick sections) move into Web Design. Nothing is deleted.
update section_gen.projects set workspace_id = 'ws_web_design' where workspace_id is null;

commit;
