#!/usr/bin/env bash
# Copies Imagio's data from its Supabase cloud project ("imagio") into Imagio's own
# database on the VM. Run it once, after the schema migration, from the
# folder that holds the Imagio Supabase stack.
#
#   OLD_DB_URL='postgresql://postgres.<ref>:<password>@<pooler-host>:5432/postgres' \
#     bash copy-data.sh
#
# OLD_DB_URL: the cloud project's "Session pooler" connection string
# (Supabase dashboard > Connect). Wrap it in single quotes.
#
# What it copies:
#   1. Sign-in accounts of Imagio members (same ids and passwords, so nothing changes
#      for them): everyone matching section_gen.allowed_emails, plus anyone who owns data.
#   2. Every row of every section_gen table (projects, sections, templates, fills, roles,
#      allowances, usage history).
# It does not touch the old database: it only reads from it.
set -euo pipefail

: "${OLD_DB_URL:?Set OLD_DB_URL to the cloud Session pooler connection string}"
DOCKER="${DOCKER:-podman}"            # container tool; DOCKER=docker on a Docker host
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

echo "1/2 Copying sign-in accounts..."
old -c "\\copy (select instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, '', '', '', '' from auth.users where id in ($USERS_SQL)) to stdout with csv" \
  | new -c "\\copy auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change) from stdin with csv"
old -c "\\copy (select provider_id, user_id, identity_data, provider, created_at, updated_at from auth.identities where user_id in ($USERS_SQL)) to stdout with csv" \
  | new -c "\\copy auth.identities (provider_id, user_id, identity_data, provider, created_at, updated_at) from stdin with csv"

echo "2/2 Copying Imagio's tables..."
# The migrations seed default roles, budget, app settings and workspaces; replace them with the real ones.
new -c "truncate section_gen.budget_settings, section_gen.role_allowances, section_gen.app_settings, section_gen.workspaces cascade"
"$DOCKER" exec -i "$DB" pg_dump "$OLD_DB_URL" --data-only --schema=section_gen --no-owner --no-privileges \
  | new

# Budgets follow four roles: admin, designer, developer and user. Fold any older role names into user.
new -c "insert into section_gen.role_allowances (role, monthly_usd, description) values
          ('user', 10, 'User: fills approved templates with content and uses the code'),
          ('admin', null, 'Admin: builds sections with AI, approves templates, sets budgets and approves extra usage'),
          ('designer', 10, 'Web Designer: builds sections with AI and works on projects; no admin controls'),
          ('developer', 10, 'Web Developer: builds sections with AI and works on projects; no admin controls')
        on conflict (role) do nothing;
        update section_gen.user_roles set role = 'user' where role not in ('admin', 'designer', 'developer', 'user');
        delete from section_gen.role_allowances where role not in ('admin', 'designer', 'developer', 'user');"

# If the cloud project didn't have workspaces yet, start with the default two and put every
# project in Web Design, as the team-roles migration does.
new -c "do \$\$ begin
          if not exists (select 1 from section_gen.workspaces) then
            insert into section_gen.workspaces (id, name, created_by) values ('ws_web_design', 'Web Design', 'setup'), ('ws_web_dev', 'Web Dev', 'setup');
            update section_gen.projects set workspace_id = 'ws_web_design' where workspace_id is null;
          end if;
        end \$\$;"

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
