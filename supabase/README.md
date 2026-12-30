# Imagio database

Imagio has its own Supabase project (cloud: `imagio`, ref `pgofjpabbdcmopyaidnq`), or its own
self-hosted stack on the VM (see `deploy/vm/README.md`). Both use the same files:

1. `migrations/20261212000000_imagio_schema.sql`: the whole schema. Already applied to the
   cloud `imagio` project on 2026-12-12.
2. `migrations/20261216000000_team_roles_workspaces.sql`: Web Designer and Web Developer roles,
   the Can approve switch, team workspaces (Web Design, Web Dev) and sharing of projects and
   filled templates. Existing projects move into Web Design. Run it once in the SQL editor
   (safe to run before the matching app version is deployed).
3. `migrations/20261230000000_access_and_budget_fixes.sql`: tighter access and budget rules, and the idle
   sign-out setting. Run it once in the SQL editor (safe to repeat, and to run before the matching app
   version is deployed). It deletes nothing.
4. `copy-from-content-intake.sql`: one-time data copy from the old shared content-intake
   project. Run it in the new project's SQL editor (it pulls the data over with dblink;
   fill in content-intake's Session pooler host, user and password first). On the VM use
   `deploy/vm/copy-data.sh` instead.

## Cloud project settings (dashboard)

- **Data API > Exposed schemas**: add `section_gen`.
- **Authentication > Sign In / Providers**: turn off "Allow new users to sign up". Email
  provider stays on. People join through Imagio's Request access + Admin approval, and no
  email is sent.

## App environment (Vercel or the VM)

```ini
NEXT_PUBLIC_SUPABASE_URL=https://pgofjpabbdcmopyaidnq.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...   # Project Settings > API Keys
SUPABASE_SERVICE_ROLE_KEY=...                              # secret key; server only, never NEXT_PUBLIC
```

`usage_allowances.sql`, `templates.sql` and `roles_admin_user.sql` are the old step-by-step
scripts for content-intake, kept for history.
