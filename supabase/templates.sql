-- Superseded: a fresh database only needs supabase/migrations/20261212000000_imagio_schema.sql.
-- Kept for the history of the old shared content-intake project.
-- Forma: review, templates and user roles (Phase 1).
-- Run once in the Supabase SQL editor of the content-intake project. Safe to run again.
--
-- Roles: admins (section_gen.user_roles.role = 'admin') design with Claude, review and approve.
-- Everyone else on the access list (section_gen.allowed_emails) is a user: they see approved
-- templates and only their own filled sections. Add an admin with:
--   insert into section_gen.user_roles (email, role) values ('name@cadence.com', 'admin')
--   on conflict (email) do update set role = 'admin';

-- 1. Roles (already there if supabase/usage_allowances.sql was run; this only fills gaps).
create table if not exists section_gen.user_roles (
  email text primary key,
  role text not null default 'creator',
  monthly_usd numeric,
  updated_at timestamptz not null default now()
);
alter table section_gen.user_roles enable row level security;

create or replace function section_gen.my_email() returns text
language sql stable set search_path = '' as $$
  select lower(coalesce(auth.jwt() ->> 'email', ''));
$$;

create or replace function section_gen.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select section_gen.is_member() and exists (
    select 1 from section_gen.user_roles r where r.email = section_gen.my_email() and r.role = 'admin'
  );
$$;
grant execute on function section_gen.my_email() to authenticated;
grant execute on function section_gen.is_admin() to authenticated;

drop policy if exists "own or admin read" on section_gen.user_roles;
create policy "own or admin read" on section_gen.user_roles for select to authenticated
  using (email = section_gen.my_email() or section_gen.is_admin());
drop policy if exists "admins write" on section_gen.user_roles;
create policy "admins write" on section_gen.user_roles for all to authenticated
  using (section_gen.is_admin()) with check (section_gen.is_admin());
grant select, insert, update, delete on section_gen.user_roles to authenticated;

-- 2. Projects and sections (Claude designs) become admin-only.
drop policy if exists "members read projects" on section_gen.projects;
drop policy if exists "members insert projects" on section_gen.projects;
drop policy if exists "members update projects" on section_gen.projects;
drop policy if exists "members delete projects" on section_gen.projects;
drop policy if exists "admins manage projects" on section_gen.projects;
create policy "admins manage projects" on section_gen.projects for all to authenticated
  using ((select section_gen.is_admin())) with check ((select section_gen.is_admin()));

drop policy if exists "members read sections" on section_gen.sections;
drop policy if exists "members insert sections" on section_gen.sections;
drop policy if exists "members update sections" on section_gen.sections;
drop policy if exists "members delete sections" on section_gen.sections;
drop policy if exists "admins manage sections" on section_gen.sections;
create policy "admins manage sections" on section_gen.sections for all to authenticated
  using ((select section_gen.is_admin())) with check ((select section_gen.is_admin()));

-- 3. Approved templates: everyone on the access list reads approved ones; admins manage all.
create table if not exists section_gen.templates (
  id text primary key,
  title text not null default '',
  status text not null default 'approved' check (status in ('approved', 'retired')),
  project_id text,
  data jsonb not null,
  created_by uuid default auth.uid(),
  updated_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table section_gen.templates enable row level security;
drop trigger if exists templates_touch on section_gen.templates;
create trigger templates_touch before update on section_gen.templates
  for each row execute function section_gen.touch();

drop policy if exists "members read approved templates" on section_gen.templates;
create policy "members read approved templates" on section_gen.templates for select to authenticated
  using ((select section_gen.is_member()) and (status = 'approved' or (select section_gen.is_admin())));
drop policy if exists "admins manage templates" on section_gen.templates;
create policy "admins manage templates" on section_gen.templates for all to authenticated
  using ((select section_gen.is_admin())) with check ((select section_gen.is_admin()));
grant select, insert, update, delete on section_gen.templates to authenticated;

-- 4. Sections people make from templates ("fills"): each person sees their own; admins see all.
create table if not exists section_gen.fills (
  id text primary key,
  template_id text not null references section_gen.templates(id) on delete restrict,
  title text not null default '',
  data jsonb not null,
  created_by uuid not null default auth.uid(),
  updated_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists fills_created_by on section_gen.fills (created_by);
create index if not exists fills_template on section_gen.fills (template_id);
alter table section_gen.fills enable row level security;
drop trigger if exists fills_touch on section_gen.fills;
create trigger fills_touch before update on section_gen.fills
  for each row execute function section_gen.touch();

drop policy if exists "own or admin read fills" on section_gen.fills;
create policy "own or admin read fills" on section_gen.fills for select to authenticated
  using ((select section_gen.is_member()) and (created_by = (select auth.uid()) or (select section_gen.is_admin())));
drop policy if exists "members add own fills" on section_gen.fills;
create policy "members add own fills" on section_gen.fills for insert to authenticated
  with check ((select section_gen.is_member()) and created_by = (select auth.uid()));
drop policy if exists "own or admin update fills" on section_gen.fills;
create policy "own or admin update fills" on section_gen.fills for update to authenticated
  using ((select section_gen.is_member()) and (created_by = (select auth.uid()) or (select section_gen.is_admin())))
  with check ((select section_gen.is_member()));
drop policy if exists "own or admin delete fills" on section_gen.fills;
create policy "own or admin delete fills" on section_gen.fills for delete to authenticated
  using ((select section_gen.is_member()) and (created_by = (select auth.uid()) or (select section_gen.is_admin())));
grant select, insert, update, delete on section_gen.fills to authenticated;

-- 5. Images people upload into templates. Public, so exported code can link to them.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('forma-images', 'forma-images', true, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
on conflict (id) do nothing;

drop policy if exists "forma images upload own folder" on storage.objects;
create policy "forma images upload own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'forma-images' and section_gen.is_member() and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "forma images delete own" on storage.objects;
create policy "forma images delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'forma-images' and (owner_id = (select auth.uid())::text or section_gen.is_admin()));
