-- Imagio: the complete database schema, as it ran in production on 2026-12-12.
--
-- Run once against a fresh Supabase database (self-hosted or cloud), as the postgres user:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/20261212000000_imagio_schema.sql
-- It replaces supabase/usage_allowances.sql and supabase/templates.sql, the step-by-step
-- scripts used on the old shared content-intake project.
--
-- Then expose the schema to the API: add section_gen to PGRST_DB_SCHEMAS (self-hosted .env)
-- or to "Exposed schemas" (Supabase dashboard > API settings).

create schema if not exists section_gen;
grant usage on schema section_gen to anon, authenticated;

-- ---------------------------------------------------------------- tables

create table section_gen.allowed_emails (
  pattern text primary key,            -- matched with ILIKE, so '%@cadence.com' works
  created_at timestamptz not null default now()
);

create table section_gen.role_allowances (
  role text primary key,
  monthly_usd numeric check (monthly_usd is null or monthly_usd >= 0),  -- null = no limit
  description text not null default ''
);

create table section_gen.user_roles (
  email text primary key check (email = lower(email)),
  role text not null default 'user' references section_gen.role_allowances(role) on update cascade,
  monthly_usd numeric check (monthly_usd is null or monthly_usd >= 0),
  updated_at timestamptz not null default now()
);

create table section_gen.budget_settings (
  id boolean primary key default true check (id),   -- single row
  team_monthly_usd numeric not null default 200,
  warn_at numeric[] not null default '{0.7,0.9}',
  updated_at timestamptz not null default now()
);

-- App-wide settings, edited on the Admin page.
create table section_gen.app_settings (
  id boolean primary key default true check (id),   -- single row
  allowed_domains text[] not null default '{cadence.com}',   -- who may request access
  code_valid_days integer not null default 7 check (code_valid_days between 1 and 30),
  updated_at timestamptz not null default now()
);

-- Sign-up requests. Admins approve them on the Admin page; no email is ever sent.
create table section_gen.access_requests (
  id bigint generated always as identity primary key,
  email text not null check (email = lower(email)),
  name text not null default '',
  note text not null default '',
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  decided_by text,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index access_requests_one_pending on section_gen.access_requests (email) where status = 'pending';

-- One-time 6-digit setup codes an admin hands over by hand. Only a hash is kept.
-- No grants: only the server (service role) reads or writes this table.
create table section_gen.setup_codes (
  email text primary key check (email = lower(email)),
  code_hash text not null,
  expires_at timestamptz not null,
  attempts integer not null default 0,
  created_by text,
  created_at timestamptz not null default now()
);

create table section_gen.projects (
  id text primary key,
  kind text not null default 'project' check (kind in ('project', 'blank')),
  name text not null,
  data jsonb not null,
  created_by uuid default auth.uid(),
  updated_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index projects_updated_at_idx on section_gen.projects (updated_at desc);

create table section_gen.sections (
  id text primary key,
  project_id text not null references section_gen.projects(id) on delete cascade,
  title text not null,
  data jsonb not null,
  created_by uuid default auth.uid(),
  updated_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index sections_project_id_idx on section_gen.sections (project_id);
create index sections_updated_at_idx on section_gen.sections (updated_at desc);

create table section_gen.templates (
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

create table section_gen.fills (
  id text primary key,
  template_id text not null references section_gen.templates(id) on delete restrict,
  title text not null default '',
  data jsonb not null,
  created_by uuid not null default auth.uid(),
  updated_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index fills_created_by on section_gen.fills (created_by);
create index fills_template on section_gen.fills (template_id);

create table section_gen.usage_events (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid(),
  email text not null,
  project_id text,
  section_id text,
  label text not null,
  model text not null,
  premium boolean not null default false,
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  cache_read_tokens integer not null default 0 check (cache_read_tokens >= 0),
  cache_write_tokens integer not null default 0 check (cache_write_tokens >= 0),
  cost_usd numeric not null default 0 check (cost_usd >= 0),
  cache_savings_usd numeric not null default 0 check (cache_savings_usd >= 0),
  created_at timestamptz not null default now()
);
create index usage_events_user_month on section_gen.usage_events (user_id, created_at);
create index usage_events_created on section_gen.usage_events (created_at);

create table section_gen.allowance_requests (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid(),
  email text not null,
  month date not null default date_trunc('month', now())::date,
  amount_usd numeric not null check (amount_usd > 0),
  note text not null default '',
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  approved_usd numeric check (approved_usd is null or approved_usd >= 0),
  decided_by text,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index allowance_requests_user_month on section_gen.allowance_requests (user_id, month);

-- ---------------------------------------------------------------- functions

create function section_gen.my_email() returns text
language sql stable set search_path = '' as $$
  select lower(coalesce(auth.jwt() ->> 'email', ''));
$$;

create function section_gen.is_member() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from section_gen.allowed_emails a
    where coalesce(auth.jwt() ->> 'email', '') ilike a.pattern
  );
$$;

create function section_gen.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select section_gen.is_member() and exists (
    select 1 from section_gen.user_roles r where r.email = section_gen.my_email() and r.role = 'admin'
  );
$$;

create function section_gen.touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;

create function section_gen.my_allowance() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me text := section_gen.my_email();
  r record;
  base numeric;
  extra numeric;
  spent numeric;
  pending numeric;
  month_start timestamptz := date_trunc('month', now());
  warn numeric[];
begin
  if not section_gen.is_member() then
    raise exception 'not a member';
  end if;
  select coalesce(u.role, 'user') as role, u.monthly_usd as override into r
    from (select 1) one left join section_gen.user_roles u on u.email = me;
  select coalesce(r.override, a.monthly_usd) into base from section_gen.role_allowances a where a.role = r.role;
  if r.override is null and not exists (select 1 from section_gen.role_allowances a where a.role = r.role) then
    base := 0;
  end if;
  select coalesce(sum(q.approved_usd), 0) into extra from section_gen.allowance_requests q
    where q.user_id = auth.uid() and q.month = month_start::date and q.status = 'approved';
  select coalesce(sum(q.amount_usd), 0) into pending from section_gen.allowance_requests q
    where q.user_id = auth.uid() and q.month = month_start::date and q.status = 'pending';
  select coalesce(sum(e.cost_usd), 0) into spent from section_gen.usage_events e
    where e.user_id = auth.uid() and e.created_at >= month_start;
  select s.warn_at into warn from section_gen.budget_settings s where s.id;
  return jsonb_build_object(
    'role', r.role,
    'limit_usd', case when base is null then null else base + extra end,
    'base_usd', base,
    'extra_usd', extra,
    'pending_usd', pending,
    'spent_usd', spent,
    'warn_at', to_jsonb(coalesce(warn, '{0.7,0.9}')),
    'month', month_start::date
  );
end;
$$;

create function section_gen.record_usage(p_label text, p_model text, p_project_id text, p_section_id text,
  p_premium boolean, p_input integer, p_output integer, p_cache_read integer, p_cache_write integer,
  p_cost numeric, p_savings numeric) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not section_gen.is_member() then
    raise exception 'not a member';
  end if;
  insert into section_gen.usage_events (user_id, email, project_id, section_id, label, model, premium,
    input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd, cache_savings_usd)
  values (auth.uid(), section_gen.my_email(), p_project_id, p_section_id, left(p_label, 80), left(p_model, 80), coalesce(p_premium, false),
    greatest(p_input, 0), greatest(p_output, 0), greatest(p_cache_read, 0), greatest(p_cache_write, 0),
    greatest(coalesce(p_cost, 0), 0), greatest(coalesce(p_savings, 0), 0));
end;
$$;

create function section_gen.request_more(p_amount numeric, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not section_gen.is_member() then
    raise exception 'not a member';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount > 1000 then
    raise exception 'amount must be between 0 and 1000';
  end if;
  if exists (select 1 from section_gen.allowance_requests q where q.user_id = auth.uid() and q.status = 'pending'
             and q.month = date_trunc('month', now())::date) then
    raise exception 'you already have a pending request';
  end if;
  insert into section_gen.allowance_requests (user_id, email, amount_usd, note)
  values (auth.uid(), section_gen.my_email(), p_amount, left(coalesce(p_note, ''), 500));
end;
$$;

create function section_gen.decide_request(p_id bigint, p_approve boolean, p_amount numeric default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not section_gen.is_admin() then
    raise exception 'admins only';
  end if;
  update section_gen.allowance_requests q set
    status = case when p_approve then 'approved' else 'declined' end,
    approved_usd = case when p_approve then greatest(coalesce(p_amount, q.amount_usd), 0) else null end,
    decided_by = section_gen.my_email(),
    decided_at = now()
  where q.id = p_id and q.status = 'pending';
end;
$$;

create function section_gen.usage_by_person(p_month date default date_trunc('month', now())::date)
returns table(email text, role text, limit_usd numeric, spent_usd numeric, calls bigint, premium_usd numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not section_gen.is_admin() then
    raise exception 'admins only';
  end if;
  return query
  with people as (
    select e.email from section_gen.usage_events e where e.created_at >= p_month and e.created_at < (p_month + interval '1 month')
    union select u.email from section_gen.user_roles u
  ),
  spend as (
    select e.email, sum(e.cost_usd) as spent, count(*) as calls, sum(case when e.premium then e.cost_usd else 0 end) as prem
    from section_gen.usage_events e
    where e.created_at >= p_month and e.created_at < (p_month + interval '1 month')
    group by e.email
  ),
  extra as (
    select q.email, sum(q.approved_usd) as extra from section_gen.allowance_requests q
    where q.month = p_month and q.status = 'approved' group by q.email
  )
  select p.email, coalesce(u.role, 'user'),
    -- null = no limit (a role whose allowance is null, such as admin, and no personal override)
    case when u.monthly_usd is null and a.role is not null and a.monthly_usd is null then null
         else coalesce(u.monthly_usd, a.monthly_usd, 0) + coalesce(x.extra, 0) end,
    coalesce(s.spent, 0), coalesce(s.calls, 0), coalesce(s.prem, 0)
  from people p
  left join section_gen.user_roles u on u.email = p.email
  left join section_gen.role_allowances a on a.role = coalesce(u.role, 'user')
  left join spend s on s.email = p.email
  left join extra x on x.email = p.email
  order by coalesce(s.spent, 0) desc;
end;
$$;

-- "Request access" on the sign-in screen, before anyone is signed in, so anon may call it.
create function section_gen.request_access(p_email text, p_name text, p_note text) returns text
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
  if exists (select 1 from section_gen.allowed_emails a where e ilike a.pattern) then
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

revoke execute on all functions in schema section_gen from public, anon;
grant execute on function
  section_gen.my_email(), section_gen.is_member(), section_gen.is_admin(), section_gen.my_allowance(),
  section_gen.record_usage(text, text, text, text, boolean, integer, integer, integer, integer, numeric, numeric),
  section_gen.request_more(numeric, text), section_gen.decide_request(bigint, boolean, numeric),
  section_gen.usage_by_person(date)
  to authenticated;
grant execute on function section_gen.request_access(text, text, text) to anon, authenticated;

-- For the server's setup-code check: the account id for an email. Service role only.
create function section_gen.auth_user_id(p_email text) returns uuid
language sql stable security definer set search_path = '' as $$
  select u.id from auth.users u where lower(u.email) = lower(p_email) limit 1;
$$;
revoke execute on function section_gen.auth_user_id(text) from public, anon, authenticated;
grant usage on schema section_gen to service_role;
grant execute on function section_gen.auth_user_id(text) to service_role;
grant select, insert, update, delete on all tables in schema section_gen to service_role;

-- ---------------------------------------------------------------- triggers

create trigger projects_touch before update on section_gen.projects for each row execute function section_gen.touch();
create trigger sections_touch before update on section_gen.sections for each row execute function section_gen.touch();
create trigger templates_touch before update on section_gen.templates for each row execute function section_gen.touch();
create trigger fills_touch before update on section_gen.fills for each row execute function section_gen.touch();

-- ---------------------------------------------------------------- row level security

alter table section_gen.allowed_emails enable row level security;      -- no policies: managed in SQL only
alter table section_gen.role_allowances enable row level security;
alter table section_gen.user_roles enable row level security;
alter table section_gen.budget_settings enable row level security;
alter table section_gen.app_settings enable row level security;
alter table section_gen.access_requests enable row level security;
alter table section_gen.setup_codes enable row level security;          -- no policies: server only
alter table section_gen.projects enable row level security;
alter table section_gen.sections enable row level security;
alter table section_gen.templates enable row level security;
alter table section_gen.fills enable row level security;
alter table section_gen.usage_events enable row level security;
alter table section_gen.allowance_requests enable row level security;

create policy "members read" on section_gen.role_allowances for select to authenticated using (section_gen.is_member());
create policy "admins write" on section_gen.role_allowances for all to authenticated
  using (section_gen.is_admin()) with check (section_gen.is_admin());

create policy "own or admin read" on section_gen.user_roles for select to authenticated
  using (email = section_gen.my_email() or section_gen.is_admin());
create policy "admins write" on section_gen.user_roles for all to authenticated
  using (section_gen.is_admin()) with check (section_gen.is_admin());

create policy "members read" on section_gen.budget_settings for select to authenticated using (section_gen.is_member());
create policy "admins write" on section_gen.budget_settings for update to authenticated
  using (section_gen.is_admin()) with check (section_gen.is_admin());

create policy "admins manage app settings" on section_gen.app_settings for all to authenticated
  using (section_gen.is_admin()) with check (section_gen.is_admin());
create policy "admins read access requests" on section_gen.access_requests for select to authenticated
  using (section_gen.is_admin());

create policy "admins manage projects" on section_gen.projects for all to authenticated
  using ((select section_gen.is_admin())) with check ((select section_gen.is_admin()));
create policy "admins manage sections" on section_gen.sections for all to authenticated
  using ((select section_gen.is_admin())) with check ((select section_gen.is_admin()));

create policy "admins manage templates" on section_gen.templates for all to authenticated
  using ((select section_gen.is_admin())) with check ((select section_gen.is_admin()));
create policy "members read approved templates" on section_gen.templates for select to authenticated
  using ((select section_gen.is_member()) and (status = 'approved' or (select section_gen.is_admin())));

create policy "members add own fills" on section_gen.fills for insert to authenticated
  with check ((select section_gen.is_member()) and created_by = (select auth.uid()));
create policy "own or admin read fills" on section_gen.fills for select to authenticated
  using ((select section_gen.is_member()) and (created_by = (select auth.uid()) or (select section_gen.is_admin())));
-- Code review fix: the update check now also pins ownership, so a member can't hand a fill to someone else.
create policy "own or admin update fills" on section_gen.fills for update to authenticated
  using ((select section_gen.is_member()) and (created_by = (select auth.uid()) or (select section_gen.is_admin())))
  with check ((select section_gen.is_member()) and (created_by = (select auth.uid()) or (select section_gen.is_admin())));
create policy "own or admin delete fills" on section_gen.fills for delete to authenticated
  using ((select section_gen.is_member()) and (created_by = (select auth.uid()) or (select section_gen.is_admin())));

create policy "own or admin read" on section_gen.usage_events for select to authenticated
  using (user_id = auth.uid() or section_gen.is_admin());
create policy "own or admin read" on section_gen.allowance_requests for select to authenticated
  using (user_id = auth.uid() or section_gen.is_admin());

grant select on section_gen.usage_events, section_gen.allowance_requests, section_gen.access_requests to authenticated;
grant select, update on section_gen.budget_settings to authenticated;
grant select, insert, update, delete on
  section_gen.role_allowances, section_gen.user_roles, section_gen.app_settings,
  section_gen.projects, section_gen.sections, section_gen.templates, section_gen.fills
  to authenticated;

-- ---------------------------------------------------------------- image storage

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('forma-images', 'forma-images', true, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
on conflict (id) do nothing;

create policy "forma images upload own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'forma-images' and section_gen.is_member()
              and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "forma images delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'forma-images' and (owner_id = (select auth.uid())::text or section_gen.is_admin()));

-- ---------------------------------------------------------------- defaults

insert into section_gen.role_allowances (role, monthly_usd, description) values
  ('user', 10, 'User: fills approved templates with content and uses the code'),
  ('admin', null, 'Admin: builds sections with AI, approves templates, sets budgets and approves extra usage')
on conflict (role) do nothing;
insert into section_gen.budget_settings (id) values (true) on conflict do nothing;
insert into section_gen.app_settings (id) values (true) on conflict do nothing;
