# Imagio setup

One page with everything needed to run Imagio, on a PC for development or on the VM.

| | Local PC | VM (production) |
|---|---|---|
| Database and sign-in | Supabase cloud project **imagio** | Self-hosted Supabase in `imagio-*` containers |
| App | `npm run dev` on port 3000 | Podman container on port 3100, behind nginx |
| Settings file | `.env.local` in the app folder | Supabase `.env` + `imagio-app.env` in `/opt/imagio/supabase` |

---

## 1. Tech stack

| Part | What |
|---|---|
| App framework | Next.js 16 (App Router), React 19, TypeScript |
| Styling | Tailwind CSS 4 |
| Runtime | Node.js 22 |
| Database | PostgreSQL 17 through Supabase, schema `section_gen` |
| Sign-in | Supabase Auth (email + password) |
| Data API | Supabase REST (PostgREST), with row-level security |
| File storage | Supabase Storage, bucket `forma-images` |
| AI | JEDAI on the VM (or the Anthropic API directly), through `@anthropic-ai/sdk` |
| Other libraries | `@supabase/supabase-js`, `pdfjs-dist` (PDF reading), `zod` (input checks) |
| Tests and checks | Vitest, ESLint, TypeScript |
| VM hosting | Podman (rootful or rootless, same as content-intake) with podman-compose, nginx in front, RHEL 9 |

---

## 2. Env variables

**Where they go:** on a PC, `.env.local` in the app folder (copy `.env.example`). On the VM,
the two `NEXT_PUBLIC_*` values are build arguments (step 7) and the server values go in
`/opt/imagio/supabase/imagio-app.env`.

`NEXT_PUBLIC_*` values are baked into the browser code when the app is built. Change one, and
you must rebuild (or restart `npm run dev`).

### Required

| Variable | Purpose | Example |
|---|---|---|
| `ANTHROPIC_API_KEY` | Key for the AI service. Server only, never sent to the browser. | `sk-ant-api03-...` |
| `NEXT_PUBLIC_SUPABASE_URL` | Address of the Supabase API. | Local: `https://pgofjpabbdcmopyaidnq.supabase.co`  VM: `https://imagio-api.example.com` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Public key the browser uses to talk to Supabase. Safe to expose; row-level security protects the data. `NEXT_PUBLIC_SUPABASE_ANON_KEY` is accepted instead. | Cloud: `sb_publishable_...` (Dashboard > Project Settings > API Keys)  VM: `ANON_KEY` from the Supabase `.env` |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only key for the Admin page: creating accounts, approving access requests, setup codes. Never put it in a `NEXT_PUBLIC_` variable. | Cloud: `sb_secret_...` or the legacy `service_role` key  VM: `SERVICE_ROLE_KEY` from the Supabase `.env` |

### Optional (defaults shown)

| Variable | Purpose | Default |
|---|---|---|
| `ANTHROPIC_BASE_URL` | Address of the AI gateway. On the VM this is JEDAI's address. | `https://api.anthropic.com` |
| `CLAUDE_GENERATE_MODEL` | Model for the 3 designs | `claude-sonnet-5-5` |
| `CLAUDE_REFINE_MODEL` | Model for refinements, PDF reading, image parts, template review | `claude-sonnet-5-5` |
| `CLAUDE_PREMIUM_MODEL` | Model when **Premium** is ticked | `claude-opus-5-5` |
| `CLAUDE_BRIEF_MODEL` | Model for the chat step (questions and brief) | `claude-haiku-5-5` |
| `CLAUDE_BRIEF_WEB_MODEL` | Chat step when the message has links to open | `claude-sonnet-5-5` |
| `CLAUDE_ENHANCE_MODEL` | Enhance prompt | same as `CLAUDE_BRIEF_MODEL` |
| `CLAUDE_PREMIUM_ENABLED` | `false` hides the Premium option | `true` |
| `CLAUDE_GENERATE_EFFORT` | Effort for designs: `low`, `medium`, `high`, `xhigh`, `max` | `medium` |
| `CLAUDE_REFINE_EFFORT` | Effort for refinements | `medium` |
| `UPSCALE_URL` | Address of the image upscaler ([section 10](#10-image-upscaling-optional)). Upscaling is off without it. VM: `http://imagio-upscaler:8200` | not set |
| `ALLOW_NO_AUTH` | `true` lets a production build run without Supabase (no sign-in). Only for a private test. | not set |

### Example `.env.local` (local PC, cloud database)

```ini
ANTHROPIC_API_KEY=sk-ant-api03-...
NEXT_PUBLIC_SUPABASE_URL=https://pgofjpabbdcmopyaidnq.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
SUPABASE_SERVICE_ROLE_KEY=sb_secret_...
```

Never commit `.env.local` or `imagio-app.env`; both are ignored by git and left out of the container image.

---

## 3. DB setup

All tables, functions, access rules and the storage bucket are created by the files in
`supabase/migrations/`, run in name order:
1. `20261212000000_imagio_schema.sql`: the base schema.
2. `20261216000000_team_roles_workspaces.sql`: Web Designer / Web Developer roles, the Can approve
   switch, team workspaces and sharing.
3. `20261230000000_access_and_budget_fixes.sql`: tighter access rules and budget counting, and the idle sign-out
   setting. Safe to run more than once, before or after the matching app version. It deletes nothing.

Table-by-table details are in [README.md](README.md#database).

**Cloud project imagio (local PC):** file 1 is already applied. Run files 2 and 3 once, in order: Supabase
dashboard > SQL Editor > paste the file's contents > Run. Then check, in the Supabase dashboard:
- Project Settings > Data API > **Exposed schemas** includes `section_gen`.
  (Without it, sign-in works but the app says "No access yet".)

**New self-hosted database (VM):**
1. In `/opt/imagio/supabase/.env` set `PGRST_DB_SCHEMAS=public,storage,graphql_public,section_gen`.
2. Start the stack (step 7), then create the tables:
   ```bash
   for f in /opt/imagio/app/supabase/migrations/*.sql; do
     podman exec -i imagio-db psql -U postgres -v ON_ERROR_STOP=1 < "$f"
   done
   podman restart imagio-rest
   ```
3. Copy the existing data from the cloud project, once: see [section 9](#9-move-the-existing-data-to-the-vm).

**Backup (VM):**
`podman exec imagio-db pg_dump -U postgres -Fc postgres > /opt/imagio/backups/imagio-$(date +%F).dump`

---

## 4. Auth setup

How sign-in works: email + password accounts. No email is ever sent.
1. A new person clicks **Request access** on the sign-in page. Only domains listed in
   Admin > Settings are accepted (`cadence.com` by default).
2. An admin approves them in **Admin > Access requests** and gets a one-time 6-digit code
   (valid 7 days by default).
3. The admin sends the code by hand. The person picks **I have a setup code**, enters it and
   sets a password.

Who gets in:
- **Member**: email matches a row in `section_gen.allowed_emails`.
- Roles, in `section_gen.user_roles.role` (set on **Admin > Members**):

  | Role | Can do | Monthly AI budget |
  |---|---|---|
  | `admin` | Everything, including the Admin page, budgets and members | No limit |
  | `designer` (Web Designer) | Projects, AI design, Image studio, PDF to HTML, Brand library, Review. No Admin page | $10 |
  | `developer` (Web Developer) | Same as Web Designer | $10 |
  | `user` | Approved templates only: fill them in and copy the code | $10 |

  Anyone without a row is a `user`.
- **Can approve** (`user_roles.can_approve`): lets a Web Designer or Web Developer approve designs
  as templates, from any workspace. Admins can always approve.
- **Workspaces** (**Admin > Workspaces**): groups such as Web Design and Web Dev. Every project
  belongs to one workspace, and all its members can open and edit it. A project with no workspace
  is the creator's **Personal** project. Projects can also be shared with one person as viewer
  or editor (**Share** on the project page). Users' filled templates stay private until they
  share them the same way.

- **Idle sign-out**: people are signed out after 15 minutes without activity. Their changes are saved
  first, and a message a minute before lets them stay. Change the time (5 to 480 minutes) in
  **Admin > Settings**. While a design or PDF is being made, it waits up to 30 minutes for it.

Supabase Auth settings:

| Setting | Cloud (Dashboard > Authentication) | VM (`/opt/imagio/supabase/.env`) |
|---|---|---|
| Public sign-ups off | Sign In / Providers > **Allow new users to sign up** off | `DISABLE_SIGNUP=true` |
| Email provider on | Email: enabled | `ENABLE_EMAIL_SIGNUP=true` |
| No confirmation email | Email > **Confirm email** off | `ENABLE_EMAIL_AUTOCONFIRM=true` |
| Site address | URL Configuration > Site URL (any, not used by password sign-in) | `SITE_URL=https://imagio.example.com` |

The first admin on an empty database (only needed if you don't copy data), in SQL:
```sql
insert into section_gen.allowed_emails (pattern) values ('you@cadence.com');
insert into section_gen.user_roles (email, role) values ('you@cadence.com', 'admin');
```
Then create that account in Supabase (Studio > Authentication > Add user, with a password).

---

## 5. AI / LLM calls

- **On the VM: JEDAI**, the company's AI gateway. `ANTHROPIC_BASE_URL` in `imagio-app.env` holds its
  address and `ANTHROPIC_API_KEY` the key it expects. Restart the app after changing either.
- **Without `ANTHROPIC_BASE_URL`** the app calls `https://api.anthropic.com` directly.
- The server must reach whichever address is used over HTTPS (port 443).
- **Only the server calls it**, from the routes below. Every route needs someone signed in from the
  **design team** (admin, Web Designer or Web Developer) and checks the person's monthly allowance first. Each call is logged in
  `section_gen.usage_events` with tokens and estimated cost, and in the server log as one line.

| Route | Used for | Model (default) | Effort |
|---|---|---|---|
| `POST /api/chat` | Chat: questions and brief | Brief model (`claude-haiku-5-5`), or brief-web model (`claude-sonnet-5-5`) when there are links | low |
| `POST /api/chat` | The 3 designs | Generate model (`claude-sonnet-5-5`), Premium model if ticked | medium |
| `POST /api/chat`, `POST /api/refine` | Changing a design | Refine model (`claude-sonnet-5-5`), Premium model if ticked | medium |
| `POST /api/enhance` | Enhance prompt | Enhance model (`claude-haiku-5-5`) | low |
| `POST /api/template-slots` | Template review: name fields, set limits, note risks | Refine model | low |
| `POST /api/image-regions` | Interactive images: find the parts of a picture | Refine model | low |
| `POST /api/pdf-extract` | PDF to HTML: read pages | Refine model, Premium model if ticked | low |
| `POST /api/pdf-template` | PDF to HTML: design a new template | Generate model, Premium model if ticked | medium |

Notes:
- Routes may run up to 300 seconds (`/api/enhance`: 60). nginx waits up to 300 seconds for them (`proxy_read_timeout 300s`).
- Prompt caching is on, so repeated context (design system, brief) is cheaper.
- A request the small brief model declines is retried once on `claude-sonnet-5-5`.
- At 100% of the monthly allowance, AI routes return HTTP 402 until an admin approves more.
  Requests still running count towards it. The team budget only warns, it doesn't stop anyone.
- If the allowance can't be read from the database, AI routes return HTTP 503 instead of running unchecked.
- Costs are estimates from the model name in the reply. Names the app doesn't know are priced as the
  closest family (Haiku, Sonnet or Opus), or as Sonnet if none fits.

---

## 6. Storage

| What | Where |
|---|---|
| Projects, sections, templates, fills | Supabase tables in `section_gen` (JSON in a `data` column) |
| Uploaded images (template fills, chat references) | Supabase Storage bucket `forma-images`: public read, 5 MB max, JPEG/PNG/WebP/GIF, each person uploads into a folder named after their user id |
| Theme choice, brand favourites, brand elements picked in a chat, thumbnail sizes | The browser's localStorage (per browser, not shared) |
| Everything, when no Supabase is set | The browser's localStorage (local development only) |

On the VM, storage files live in the `imagio-storage` container's volume
(`/opt/imagio/supabase/volumes/storage`). Include it in backups.

---

## 7. Build and start commands

### Local PC (Windows PowerShell)

```powershell
cd C:\path\to\AI-Section-generator
npm install
copy .env.example .env.local      # then fill in the values from section 2
npm run dev                       # http://localhost:3000
```

Other commands:

| Command | What |
|---|---|
| `npm run build` | Production build |
| `npm start` | Run the production build (port 3000) |
| `npm test` | Unit tests |
| `npm run lint` | Lint |
| `npm run typecheck` | Type check |

### VM (bash)

```bash
# 1. Supabase stack (database, auth, API, storage, studio)
cd /opt/imagio/supabase
podman compose -p imagio -f docker-compose.yml -f docker-compose.imagio.yml \
  up -d db auth rest storage imgproxy meta studio api-gw

# 2. Build the app image (public values go in here)
cd /opt/imagio/app
podman build -t localhost/imagio:latest \
  --build-arg NEXT_PUBLIC_SUPABASE_URL=https://imagio-api.example.com \
  --build-arg NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="$(grep '^ANON_KEY=' /opt/imagio/supabase/.env | cut -d= -f2-)" .

# 3. Start the app (reads imagio-app.env)
cd /opt/imagio/supabase
podman compose -p imagio -f docker-compose.yml -f docker-compose.imagio.yml up -d app
```

| Job | Command (from `/opt/imagio/supabase`) |
|---|---|
| Status | `podman ps --filter name=imagio` |
| App logs | `podman logs -f imagio-app` |
| Restart app | `podman restart imagio-app` |
| Stop everything | `podman compose -p imagio -f docker-compose.yml -f docker-compose.imagio.yml down` |
| Start on boot (once) | Rootless: `sudo loginctl enable-linger $USER` then `systemctl --user enable --now podman-restart.service`. Rootful: `sudo systemctl enable --now podman-restart.service` |
| Start upscaling after "Stop everything" | the `up -d upscaler` command in [section 10](#10-image-upscaling-optional), if you use it |
| Update the app | Unpack the new bundle into `/opt/imagio/app`, run step 2, then step 3 |

**Rootful or rootless:** run Imagio the same way content-intake runs. If content-intake's
containers show in `sudo podman ps` (rootful), put `sudo` in front of every `podman` command
here. If they show in plain `podman ps` (rootless), use the commands as written.
`podman compose` needs a provider; if it says none was found, install podman-compose
(`sudo dnf install -y epel-release && sudo dnf install -y podman-compose`).
Full VM walk-through: [deploy/vm/README.md](../deploy/vm/README.md).

---

## 8. Ports

| Port | What | Open to |
|---|---|---|
| 3000 | App, local `npm run dev` / `npm start`; also the port inside the app container | Your PC only |
| 3100 | App container on the VM | `127.0.0.1` only (nginx) |
| 8100 | Imagio Supabase API gateway on the VM (auth, REST, storage, Studio) | `127.0.0.1` only (nginx) |
| 443 / 80 | nginx: `imagio.example.com` → 3100, `imagio-api.example.com` → 8100 | Users |
| 8200 | Image upscaler inside the Imagio stack (optional) | Not published; the app container only |
| 5432 | Postgres inside the Imagio stack | Not published; containers only |
| 8000 | content-intake's own Supabase gateway (default), untouched | — |
| 443 out | The AI gateway (JEDAI, or `api.anthropic.com`) and, for the one-time copy, the cloud database pooler (5432 out) | Outbound from the VM |

Change 3100 with `IMAGIO_APP_PORT` and 8100 with `API_GW_HTTP_PORT`/`KONG_HTTP_PORT` in the
Supabase `.env` if they clash with something else.

---

## 9. Move the existing data to the VM

One-time copy from the Supabase cloud project **imagio** into the VM's database. It copies:
- **Sign-in accounts** of everyone on the access list or who owns data, with the same user ids
  and passwords, so people sign in on the VM exactly as before.
- **Every `section_gen` table**: projects, sections, templates, fills, access list, roles,
  budgets, app settings, access requests, usage history.

It only reads from the cloud project. It stops if the VM database already has projects or
templates, so it can't overwrite anything. Uploaded images are not copied: the cloud bucket
is empty today (checked 2026-12-16), so there is nothing to move.

**Before you start:** DB setup steps 1 and 2 are done (stack running, tables created).

1. **Get the cloud database password.** Cloud dashboard > Project Settings > Database >
   **Reset database password** if you don't have it. Pick one with only letters and digits;
   characters like `@ # / ? %` break the connection string.
2. **Get the connection string.** Cloud dashboard > **Connect** (top bar) > **Session pooler**.
   It looks like
   `postgresql://postgres.pgofjpabbdcmopyaidnq:[YOUR-PASSWORD]@aws-1-ap-south-1.pooler.supabase.com:5432/postgres`.
   Put your password in place of `[YOUR-PASSWORD]` (no brackets).
3. **Check the VM can reach it** (outbound port 5432):
   ```bash
   OLD_DB_URL='postgresql://postgres.pgofjpabbdcmopyaidnq:PASSWORD@HOST:5432/postgres'
   podman exec imagio-db psql "$OLD_DB_URL" -c "select count(*) from section_gen.sections"
   ```
   It should print a number (12 on 2026-12-16). A timeout means the VM's firewall blocks
   outbound 5432: ask for it to be opened to `*.pooler.supabase.com` for the copy.
4. **Run the copy** (same shell, so `OLD_DB_URL` is still set):
   ```bash
   cd /opt/imagio/supabase
   OLD_DB_URL="$OLD_DB_URL" bash /opt/imagio/app/deploy/vm/copy-data.sh
   ```
   Rootful Podman: `sudo OLD_DB_URL="$OLD_DB_URL" bash ...` instead. At the end it prints row counts: accounts, projects,
   sections, templates, fills, usage events, access list, roles.
5. **Refresh the API and check:**
   ```bash
   podman restart imagio-rest
   ```
   Open the VM app, sign in with your usual email and password, and check that projects,
   sections and templates are there. Studio (`https://imagio-api.example.com`) > Table editor >
   `section_gen` shows the rows too.
6. **Switch over.** Tell the team to use the VM address from now on. Anything saved in the
   cloud app after step 4 isn't copied, so avoid editing there in between. Keep the cloud project
   for a week or two as a fallback, then pause it.

**If it fails halfway:** the VM database may hold part of the data. Start clean by recreating
the tables, then run step 4 again:
```bash
podman exec -i imagio-db psql -U postgres -c "drop schema section_gen cascade; delete from auth.identities; delete from auth.users;"
for f in /opt/imagio/app/supabase/migrations/*.sql; do
  podman exec -i imagio-db psql -U postgres -v ON_ERROR_STOP=1 < "$f"
done
```
Only do this on the new VM database, never on the cloud project.

---

## 10. Image upscaling (optional)

Makes small pictures 2x or 4x larger: **Image studio > Upscale**, and an offer in **Interactive
images** when a picture is under 1200 px. It runs Real-ESRGAN in its own container on the VM's CPU.
Pictures never leave the VM, and it uses no AI credit.

What to expect on 4 vCPU / 16 GB: it uses up to 3 cores and about 2 GB of memory (limit 4 GB) while
it works, one picture at a time, with up to 8 waiting. An 800 x 560 picture takes about 2 to 3
minutes; the largest it accepts (2 megapixels) about 10 to 12. Restarting the container clears the line,
and a job stops by itself about 3 minutes after its page is closed.

**Turn it on (VM):**
```bash
# 1. Build it. This downloads from docker.io and pypi.org; running it needs no internet.
cd /opt/imagio/app
podman build -t localhost/imagio-upscaler:latest deploy/vm/upscaler

# 2. Use the compose file that has the upscaler in it.
cp deploy/vm/docker-compose.imagio.yml /opt/imagio/supabase/

# 3. Tell the app where it is, then start both.
cd /opt/imagio/supabase
echo 'UPSCALE_URL=http://imagio-upscaler:8200' >> imagio-app.env
podman compose -p imagio -f docker-compose.yml -f docker-compose.imagio.yml up -d upscaler
podman compose -p imagio -f docker-compose.yml -f docker-compose.imagio.yml up -d --force-recreate app
```
If Podman refuses the `cpus` or `mem_limit` lines (it can when run without root), remove them;
`UPSCALE_THREADS` still keeps one core free.

If you changed your copy of `docker-compose.imagio.yml`, add the `upscaler` part to it by hand in step 2.

**Turn it off:** remove the `UPSCALE_URL` line, run the last command again, then
`podman stop imagio-upscaler`.

**Logs:** `podman logs imagio-upscaler`
