#!/usr/bin/env bash
# Copies Imagio's data from the old shared content-intake Supabase project into
# Imagio's own database on the VM. Run it once, after the schema migration, from the
# folder that holds the Imagio Supabase stack.
#
#   OLD_DB_URL='postgresql://postgres.<ref>:<password>@<pooler-host>:5432/postgres' \
#     bash copy-data.sh
#
# OLD_DB_URL: the content-intake project's "Session pooler" connection string
# (Supabase dashboard > Connect). Wrap it in single quotes.
#
# What it copies:
#   1. Sign-in accounts of Imagio members (same ids and passwords, so nothing changes
#      for them): everyone matching section_gen.allowed_emails, plus anyone who owns data.
#   2. Every row of every section_gen table (projects, sections, templates, fills, roles,
#      allowances, usage history).
#   3. The password-login switch from content-intake's public.settings.
# It does not touch the old database: it only reads from it.
set -euo pipefail

: "${OLD_DB_URL:?Set OLD_DB_URL to the content-intake Session pooler connection string}"
DOCKER="${DOCKER:-docker}"            # use DOCKER=podman on a Podman host
DB="${IMAGIO_DB_CONTAINER:-imagio-db}"

old() { "$DOCKER" exec -i "$DB" psql "$OLD_DB_URL" -v ON_ERROR_STOP=1 -X -q "$@"; }
new() { "$DOCKER" exec -i "$DB" psql -U postgres -d postgres -v ON_ERROR_STOP=1 -X -q "$@"; }

echo "Checking the new database is empty..."
rows=$(new -At -c "select (select count(*) from section_gen.projects) + (select count(*) from section_gen.templates)")
if [ "$rows" != "0" ]; then
  echo "section_gen already has data in the new database. Stopping so nothing is overwritten." >&2
  exit 1
fi

USERS_SQL="
  with ids as (
    select created_by as id from section_gen.projects union select updated_by from section_gen.projects
    union select created_by from section_gen.sections union select updated_by from section_gen.sections
    union select created_by from section_gen.templates union select updated_by from section_gen.templates
    union select created_by from section_gen.fills union select updated_by from section_gen.fills
    union select user_id from section_gen.usage_events union select user_id from section_gen.allowance_requests
  )
  select u.id from auth.users u
  where u.id in (select id from ids)
     or exists (select 1 from section_gen.allowed_emails a where u.email ilike a.pattern)"

echo "1/3 Copying sign-in accounts..."
old -c "\\copy (select instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at from auth.users where id in ($USERS_SQL)) to stdout with csv" \
  | new -c "\\copy auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) from stdin with csv"
old -c "\\copy (select provider_id, user_id, identity_data, provider, created_at, updated_at from auth.identities where user_id in ($USERS_SQL)) to stdout with csv" \
  | new -c "\\copy auth.identities (provider_id, user_id, identity_data, provider, created_at, updated_at) from stdin with csv"

echo "2/3 Copying Imagio's tables..."
# The migration seeds default roles and budget settings; replace them with the real ones.
new -c "truncate section_gen.budget_settings, section_gen.app_settings, section_gen.role_allowances cascade"
"$DOCKER" exec -i "$DB" pg_dump "$OLD_DB_URL" --data-only --schema=section_gen --no-owner --no-privileges \
  | new

# Budgets follow two roles, admin and user. If content-intake still has the older
# creator/designer/developer/reviewer roles, fold them into user (same as roles_admin_user.sql).
new -c "insert into section_gen.role_allowances (role, monthly_usd, description) values
          ('user', 10, 'User: fills approved templates with content and uses the code'),
          ('admin', null, 'Admin: builds sections with AI, approves templates, sets budgets and approves extra usage')
        on conflict (role) do nothing;
        update section_gen.user_roles set role = 'user' where role not in ('admin', 'user');
        delete from section_gen.role_allowances where role not in ('admin', 'user');"

echo "3/3 Copying the password-login switch..."
pw=$(old -At -c "select coalesce((select password_login_enabled from public.settings where id = 'global'), true)")
new -c "insert into section_gen.app_settings (id, password_login_enabled) values (true, $pw)
        on conflict (id) do update set password_login_enabled = excluded.password_login_enabled, updated_at = now()"

echo
echo "Done. Row counts in the new database:"
new -c "select 'accounts' as what, count(*) from auth.users
        union all select 'projects', count(*) from section_gen.projects
        union all select 'sections', count(*) from section_gen.sections
        union all select 'templates', count(*) from section_gen.templates
        union all select 'fills', count(*) from section_gen.fills
        union all select 'usage events', count(*) from section_gen.usage_events
        union all select 'access list', count(*) from section_gen.allowed_emails
        union all select 'roles', count(*) from section_gen.user_roles"
