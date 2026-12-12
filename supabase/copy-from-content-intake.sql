-- One-time copy of Imagio's data from the old shared content-intake project into Imagio's
-- own Supabase project. Run it in the NEW project's SQL editor, after
-- supabase/migrations/20261212000000_imagio_schema.sql. It only reads from content-intake.
--
-- 1. In the content-intake dashboard: Connect > Session pooler. Copy its host, user and port.
-- 2. Replace the four <...> values in the dblink_connect line below. The password is
--    content-intake's database password (Settings > Database if you need to reset it).
-- 3. Run the whole script. It ends with row counts.
--
-- It copies the Imagio members' sign-in accounts (same ids and passwords) and every
-- section_gen table. Run it once, into an empty project: it stops if data is already there.

create extension if not exists dblink with schema extensions;

do $$
begin
  if exists (select 1 from section_gen.projects) or exists (select 1 from section_gen.templates) then
    raise exception 'section_gen already has data in this project. Stopping so nothing is overwritten.';
  end if;
end $$;

select extensions.dblink_connect('old',
  'host=<pooler-host> port=5432 dbname=postgres user=<pooler-user> password=<password> sslmode=require');

begin;

-- Accounts: members on the access list, plus anyone who owns Imagio data.
create temp table imagio_user_ids on commit drop as
select id from extensions.dblink('old', $q$
  with ids as (
    select created_by as id from section_gen.projects union select updated_by from section_gen.projects
    union select created_by from section_gen.sections union select updated_by from section_gen.sections
    union select created_by from section_gen.templates union select updated_by from section_gen.templates
    union select created_by from section_gen.fills union select updated_by from section_gen.fills
    union select user_id from section_gen.usage_events union select user_id from section_gen.allowance_requests
  )
  select u.id from auth.users u
  where u.id in (select id from ids)
     or exists (select 1 from section_gen.allowed_emails a where u.email ilike a.pattern)
$q$) as t(id uuid);

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change)
select t.*, '', '', '', '' from extensions.dblink('old', format($q$
  select instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
         raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  from auth.users where id = any (%L::uuid[])
$q$, (select array_agg(id) from imagio_user_ids))) as t(instance_id uuid, id uuid, aud varchar, role varchar,
  email varchar, encrypted_password varchar, email_confirmed_at timestamptz, raw_app_meta_data jsonb,
  raw_user_meta_data jsonb, created_at timestamptz, updated_at timestamptz);

insert into auth.identities (provider_id, user_id, identity_data, provider, created_at, updated_at)
select * from extensions.dblink('old', format($q$
  select provider_id, user_id, identity_data, provider, created_at, updated_at
  from auth.identities where user_id = any (%L::uuid[])
$q$, (select array_agg(id) from imagio_user_ids))) as t(provider_id text, user_id uuid, identity_data jsonb,
  provider text, created_at timestamptz, updated_at timestamptz);

-- Imagio's tables, parents first.
truncate section_gen.budget_settings, section_gen.role_allowances cascade;

insert into section_gen.role_allowances
select * from extensions.dblink('old', 'select role, monthly_usd, description from section_gen.role_allowances')
  as t(role text, monthly_usd numeric, description text);
insert into section_gen.budget_settings
select * from extensions.dblink('old', 'select id, team_monthly_usd, warn_at, updated_at from section_gen.budget_settings')
  as t(id boolean, team_monthly_usd numeric, warn_at numeric[], updated_at timestamptz);
insert into section_gen.allowed_emails
select * from extensions.dblink('old', 'select pattern, created_at from section_gen.allowed_emails')
  as t(pattern text, created_at timestamptz);
insert into section_gen.user_roles
select * from extensions.dblink('old', 'select email, role, monthly_usd, updated_at from section_gen.user_roles')
  as t(email text, role text, monthly_usd numeric, updated_at timestamptz);

-- Keep the original updated_at / updated_by: the touch triggers only run on UPDATE.
insert into section_gen.projects
select * from extensions.dblink('old', 'select id, kind, name, data, created_by, updated_by, created_at, updated_at from section_gen.projects')
  as t(id text, kind text, name text, data jsonb, created_by uuid, updated_by uuid, created_at timestamptz, updated_at timestamptz);
insert into section_gen.sections
select * from extensions.dblink('old', 'select id, project_id, title, data, created_by, updated_by, created_at, updated_at from section_gen.sections')
  as t(id text, project_id text, title text, data jsonb, created_by uuid, updated_by uuid, created_at timestamptz, updated_at timestamptz);
insert into section_gen.templates
select * from extensions.dblink('old', 'select id, title, status, project_id, data, created_by, updated_by, created_at, updated_at from section_gen.templates')
  as t(id text, title text, status text, project_id text, data jsonb, created_by uuid, updated_by uuid, created_at timestamptz, updated_at timestamptz);
insert into section_gen.fills
select * from extensions.dblink('old', 'select id, template_id, title, data, created_by, updated_by, created_at, updated_at from section_gen.fills')
  as t(id text, template_id text, title text, data jsonb, created_by uuid, updated_by uuid, created_at timestamptz, updated_at timestamptz);

insert into section_gen.usage_events overriding system value
select * from extensions.dblink('old', 'select id, user_id, email, project_id, section_id, label, model, premium, input_tokens, output_tokens,
    cache_read_tokens, cache_write_tokens, cost_usd, cache_savings_usd, created_at from section_gen.usage_events')
  as t(id bigint, user_id uuid, email text, project_id text, section_id text, label text, model text, premium boolean,
    input_tokens integer, output_tokens integer, cache_read_tokens integer, cache_write_tokens integer, cost_usd numeric,
    cache_savings_usd numeric, created_at timestamptz);
insert into section_gen.allowance_requests overriding system value
select * from extensions.dblink('old', 'select id, user_id, email, month, amount_usd, note, status, approved_usd, decided_by, decided_at, created_at
    from section_gen.allowance_requests')
  as t(id bigint, user_id uuid, email text, month date, amount_usd numeric, note text, status text, approved_usd numeric,
    decided_by text, decided_at timestamptz, created_at timestamptz);
select setval(pg_get_serial_sequence('section_gen.usage_events', 'id'), coalesce((select max(id) from section_gen.usage_events), 0) + 1, false);
select setval(pg_get_serial_sequence('section_gen.allowance_requests', 'id'), coalesce((select max(id) from section_gen.allowance_requests), 0) + 1, false);

-- Budgets follow two roles, admin and user: fold any older roles into user.
insert into section_gen.role_allowances (role, monthly_usd, description) values
  ('user', 10, 'User: fills approved templates with content and uses the code'),
  ('admin', null, 'Admin: builds sections with AI, approves templates, sets budgets and approves extra usage')
on conflict (role) do nothing;
update section_gen.user_roles set role = 'user' where role not in ('admin', 'user');
delete from section_gen.role_allowances where role not in ('admin', 'user');

commit;

select extensions.dblink_disconnect('old');

select 'accounts' as what, count(*) from auth.users
union all select 'projects', count(*) from section_gen.projects
union all select 'sections', count(*) from section_gen.sections
union all select 'templates', count(*) from section_gen.templates
union all select 'fills', count(*) from section_gen.fills
union all select 'usage events', count(*) from section_gen.usage_events
union all select 'access list', count(*) from section_gen.allowed_emails
union all select 'roles', count(*) from section_gen.user_roles;
