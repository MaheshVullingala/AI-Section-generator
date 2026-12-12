-- Imagio: budgets follow the two roles, Admin and User (run once in the Supabase SQL editor).
-- Replaces PR #7's creator/designer/developer/reviewer roles. Safe to run more than once.
begin;

insert into section_gen.role_allowances (role, monthly_usd, description) values
  ('user', 10, 'User: fills approved templates with content and uses the code')
on conflict (role) do nothing;
update section_gen.role_allowances
  set description = 'Admin: builds sections with AI, approves templates, sets budgets and approves extra usage'
  where role = 'admin';

-- Everyone who isn't an admin becomes a user (keeps any personal allowance they had).
update section_gen.user_roles set role = 'user' where role not in ('admin', 'user');
delete from section_gen.role_allowances where role not in ('admin', 'user');
alter table section_gen.user_roles alter column role set default 'user';

-- People with no role row are users.
create or replace function section_gen.my_allowance() returns jsonb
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

create or replace function section_gen.usage_by_person(p_month date default date_trunc('month', now())::date) returns table (
  email text, role text, limit_usd numeric, spent_usd numeric, calls bigint, premium_usd numeric
)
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

commit;

-- Check: should list admin (no limit) and user ($10).
select role, monthly_usd, description from section_gen.role_allowances order by role;
