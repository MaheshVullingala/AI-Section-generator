-- Imagio: access rule and budget fixes from the December 2026 code review (2026-12-30).
--
-- Run after 20261216000000_team_roles_workspaces.sql, as the postgres user (or paste it into the
-- Supabase SQL editor):
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/20261230000000_access_and_budget_fixes.sql
--
-- Safe to run before or after the matching app version is deployed, and safe to run twice.
-- It deletes nothing. The only data it changes: usage rows with an impossible cost become $0.

begin;

-- ---------------------------------------------------------------- templates (fault 10)
-- A retired template stays readable for people who have a page made from it. The inner select
-- follows the read rule on fills, so it only counts pages this person can open.
drop policy if exists "read templates behind your fills" on section_gen.templates;
create policy "read templates behind your fills" on section_gen.templates for select to authenticated
  using ((select section_gen.is_member()) and exists (select 1 from section_gen.fills f where f.template_id = templates.id));

-- ---------------------------------------------------------------- sections (fault 27)
-- True when the section is already saved in that project.
create or replace function section_gen.section_in_project(p_section text, p_project text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from section_gen.sections s where s.id = p_section and s.project_id = p_project);
$$;
revoke execute on function section_gen.section_in_project(text, text) from public, anon;
grant execute on function section_gen.section_in_project(text, text) to authenticated;

-- Approvers can save a section in review, but not add new ones to other people's projects
-- (which would also have let them open those projects). Older app versions save with an upsert,
-- which runs this check too, so a section that is already there passes.
drop policy if exists "editors add sections" on section_gen.sections;
create policy "editors add sections" on section_gen.sections for insert to authenticated
  with check (section_gen.project_access(project_id) = 'edit'
              or ((select section_gen.can_approve()) and jsonb_typeof(data -> 'review') = 'object'
                  and section_gen.section_in_project(id, project_id)));

-- Moving a section takes edit rights on both projects.
create or replace function section_gen.check_section_move() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.project_id is distinct from old.project_id and auth.uid() is not null
     and (section_gen.project_access(old.project_id) is distinct from 'edit'
          or section_gen.project_access(new.project_id) is distinct from 'edit') then
    raise exception 'You can''t move this section to another project.' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists sections_check_move on section_gen.sections;
create trigger sections_check_move before update on section_gen.sections
  for each row execute function section_gen.check_section_move();

-- ---------------------------------------------------------------- projects (fault 28)
-- Moving a project to another workspace is for its owner, its workspace's members and admins,
-- not for people it was shared with. This is the same rule the settings page shows.
create or replace function section_gen.check_project_move() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.workspace_id is distinct from old.workspace_id and auth.uid() is not null
     and not section_gen.is_admin()
     and not ((old.created_by = auth.uid() or section_gen.in_workspace(old.workspace_id))
              and (new.workspace_id is null or section_gen.in_workspace(new.workspace_id))) then
    raise exception 'You can''t move this project to another workspace.' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists projects_check_move on section_gen.projects;
create trigger projects_check_move before update on section_gen.projects
  for each row execute function section_gen.check_project_move();

-- ---------------------------------------------------------------- budgets (faults 29, 32)
-- A cost of NaN or Infinity would make the month's total meaningless and switch the limit off.
update section_gen.usage_events set cost_usd = 0 where cost_usd in ('NaN'::numeric, 'Infinity'::numeric);
update section_gen.usage_events set cache_savings_usd = 0 where cache_savings_usd in ('NaN'::numeric, 'Infinity'::numeric);
alter table section_gen.usage_events drop constraint if exists usage_events_real_numbers;
alter table section_gen.usage_events add constraint usage_events_real_numbers
  check (cost_usd < 'Infinity'::numeric and cache_savings_usd < 'Infinity'::numeric);

-- Extra budget approved after the month it was asked in counts for the month it is approved in.
create or replace function section_gen.decide_request(p_id bigint, p_approve boolean, p_amount numeric default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not section_gen.is_admin() then
    raise exception 'admins only';
  end if;
  update section_gen.allowance_requests q set
    status = case when p_approve then 'approved' else 'declined' end,
    approved_usd = case when p_approve then greatest(coalesce(p_amount, q.amount_usd), 0) else null end,
    month = case when p_approve then greatest(q.month, date_trunc('month', now())::date) else q.month end,
    decided_by = section_gen.my_email(),
    decided_at = now()
  where q.id = p_id and q.status = 'pending';
end;
$$;

-- ---------------------------------------------------------------- access list (fault 62)
-- '%@cadence.com' still lets in everyone at that domain. Everywhere else in an entry, _ and %
-- are now plain characters, so 'a_b@x.com' no longer lets in 'aXb@x.com'.
create or replace function section_gen.email_matches(p_email text, p_pattern text) returns boolean
language sql immutable set search_path = '' as $$
  select case
    when coalesce(p_email, '') = '' or coalesce(p_pattern, '') = '' then false
    when left(p_pattern, 1) = '%' then right(lower(p_email), length(p_pattern) - 1) = lower(substr(p_pattern, 2))
    else lower(p_email) = lower(p_pattern)
  end;
$$;
revoke execute on function section_gen.email_matches(text, text) from public, anon, authenticated;

create or replace function section_gen.is_member() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from section_gen.allowed_emails a where section_gen.email_matches(auth.jwt() ->> 'email', a.pattern)
  );
$$;

create or replace function section_gen.request_access(p_email text, p_name text, p_note text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  e text := lower(trim(coalesce(p_email, '')));
  domains text[];
begin
  if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(e) > 254 then
    raise exception 'Enter a valid email address.';
  end if;
  select s.allowed_domains into domains from section_gen.app_settings s where s.id;
  if not (split_part(e, '@', 2) = any (coalesce(domains, '{}'))) then
    raise exception 'Imagio is only open to % addresses.', array_to_string(array(select '@' || d from unnest(domains) d), ', ');
  end if;
  if exists (select 1 from section_gen.allowed_emails a where section_gen.email_matches(e, a.pattern)) then
    return 'member';
  end if;
  if exists (select 1 from section_gen.access_requests r where r.email = e and r.status = 'pending') then
    return 'pending';
  end if;
  if (select count(*) from section_gen.access_requests r where r.status = 'pending') >= 500 then
    raise exception 'Too many open requests. Ask an admin directly.';
  end if;
  insert into section_gen.access_requests (email, name, note) values (e, left(coalesce(p_name, ''), 120), left(coalesce(p_note, ''), 500));
  return 'requested';
end;
$$;

-- ---------------------------------------------------------------- signing out when idle
-- Minutes without activity before Imagio signs someone out (after saving). Set on the Admin page.
alter table section_gen.app_settings add column if not exists idle_minutes integer not null default 15
  check (idle_minutes between 5 and 480);

create or replace function section_gen.my_profile() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when section_gen.is_member() then jsonb_build_object(
    'email', section_gen.my_email(),
    'role', section_gen.my_role(),
    'is_admin', section_gen.is_admin(),
    'is_maker', section_gen.is_maker(),
    'can_approve', section_gen.can_approve(),
    'idle_minutes', (select s.idle_minutes from section_gen.app_settings s where s.id),
    'workspaces', coalesce((
      select jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name) order by lower(w.name))
      from section_gen.workspaces w
      where section_gen.is_admin() or section_gen.in_workspace(w.id)
    ), '[]'::jsonb)
  ) end;
$$;

commit;
