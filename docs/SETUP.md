# Imagio setup

One page with everything needed to run Imagio, on a PC for development or on the VM.

| | Local PC | VM (production) |
|---|---|---|
| Database and sign-in | Supabase cloud project **imagio** | Self-hosted Supabase in `imagio-*` containers |
| App | `npm run dev` on port 3000 | Docker container on port 3100, behind nginx |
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
| AI | Anthropic API through the official `@anthropic-ai/sdk` |
| Other libraries | `@supabase/supabase-js`, `pdfjs-dist` (PDF reading), `zod` (input checks) |
| Tests and checks | Vitest, ESLint, TypeScript |
| VM hosting | Docker or Podman, nginx in front, RHEL 9 |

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
| `CLAUDE_GENERATE_MODEL` | Model for the 3 designs | `claude-sonnet-5-5` |
| `CLAUDE_REFINE_MODEL` | Model for refinements, PDF reading, image parts, template review | `claude-sonnet-5-5` |
| `CLAUDE_PREMIUM_MODEL` | Model when **Premium** is ticked | `claude-opus-5-5` |
| `CLAUDE_BRIEF_MODEL` | Model for the chat step (questions and brief) | `claude-haiku-5-5` |
| `CLAUDE_BRIEF_WEB_MODEL` | Chat step when the message has links to open | `claude-sonnet-5-5` |
| `CLAUDE_ENHANCE_MODEL` | Enhance prompt | same as `CLAUDE_BRIEF_MODEL` |
| `CLAUDE_PREMIUM_ENABLED` | `false` hides the Premium option | `true` |
| `CLAUDE_GENERATE_EFFORT` | Effort for designs: `low`, `medium`, `high`, `xhigh`, `max` | `medium` |
| `CLAUDE_REFINE_EFFORT` | Effort for refinements | `medium` |
| `ALLOW_NO_AUTH` | `true` lets a production build run without Supabase (no sign-in). Only for a private test. | not set |

### Example `.env.local` (local PC, cloud database)

```ini
ANTHROPIC_API_KEY=sk-ant-api03-...
NEXT_PUBLIC_SUPABASE_URL=https://pgofjpabbdcmopyaidnq.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
SUPABASE_SERVICE_ROLE_KEY=sb_secret_...
```

Never commit `.env.local` or `imagio-app.env`; both are ignored by git and Docker.

---

## 3. DB setup

All tables, functions, access rules and the storage bucket are created by one file:
`supabase/migrations/20261212000000_imagio_schema.sql`. Table-by-table details are in
[README.md](README.md#database).

**Cloud project imagio (local PC):** already done. Nothing to run. Only check, in the Supabase
dashboard:
- Project Settings > Data API > **Exposed schemas** includes `section_gen`.
  (Without it, sign-in works but the app says "No access yet".)

**New self-hosted database (VM):**
1. In `/opt/imagio/supabase/.env` set `PGRST_DB_SCHEMAS=public,storage,graphql_public,section_gen`.
2. Start the stack (step 7), then create the tables:
   ```bash
   docker exec -i imagio-db psql -U postgres -v ON_ERROR_STOP=1 \
     < /opt/imagio/app/supabase/migrations/20261212000000_imagio_schema.sql
   docker restart imagio-rest
   ```
3. Copy the data from the cloud project, once. It also copies the accounts with their
   passwords:
   ```bash
   cd /opt/imagio/supabase
   OLD_DB_URL='postgresql://postgres.pgofjpabbdcmopyaidnq:<db-password>@<pooler-host>:5432/postgres' \
     bash /opt/imagio/app/deploy/vm/copy-data.sh
   ```
   Get `OLD_DB_URL` from the cloud dashboard: **Connect** > **Session pooler**.

**Backup (VM):**
`docker exec imagio-db pg_dump -U postgres -Fc postgres > /opt/imagio/backups/imagio-$(date +%F).dump`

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
- **Admin**: a member with `role = 'admin'` in `section_gen.user_roles`. Everyone else is a **user**.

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

- **Provider:** Anthropic API (`https://api.anthropic.com`), key `ANTHROPIC_API_KEY`.
  The server must reach that address over HTTPS (port 443).
- **Only the server calls it**, from the routes below. Every route needs a signed-in **admin**
  and checks the person's monthly allowance first. Each call is logged in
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
docker compose -p imagio -f docker-compose.yml -f docker-compose.imagio.yml \
  up -d db auth rest storage imgproxy meta studio api-gw

# 2. Build the app image (public values go in here)
cd /opt/imagio/app
docker build -t imagio:latest \
  --build-arg NEXT_PUBLIC_SUPABASE_URL=https://imagio-api.example.com \
  --build-arg NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="$(grep '^ANON_KEY=' /opt/imagio/supabase/.env | cut -d= -f2-)" .

# 3. Start the app (reads imagio-app.env)
cd /opt/imagio/supabase
docker compose -p imagio -f docker-compose.yml -f docker-compose.imagio.yml up -d app
```

| Job | Command (from `/opt/imagio/supabase`) |
|---|---|
| Status | `docker compose -p imagio ps` |
| App logs | `docker logs -f imagio-app` |
| Restart app | `docker restart imagio-app` |
| Stop everything | `docker compose -p imagio -f docker-compose.yml -f docker-compose.imagio.yml down` |
| Update the app | Unpack the new bundle into `/opt/imagio/app`, run step 2, then step 3 |

On Podman use `podman` and `podman compose` instead of `docker` and `docker compose`.
Full VM walk-through: [deploy/vm/README.md](../deploy/vm/README.md).

---

## 8. Ports

| Port | What | Open to |
|---|---|---|
| 3000 | App, local `npm run dev` / `npm start`; also the port inside the app container | Your PC only |
| 3100 | App container on the VM | `127.0.0.1` only (nginx) |
| 8100 | Imagio Supabase API gateway on the VM (auth, REST, storage, Studio) | `127.0.0.1` only (nginx) |
| 443 / 80 | nginx: `imagio.example.com` → 3100, `imagio-api.example.com` → 8100 | Users |
| 5432 | Postgres inside the Imagio stack | Not published; containers only |
| 8000 | content-intake's own Supabase gateway (default), untouched | — |
| 443 out | `api.anthropic.com` (AI) and, for the one-time copy, the cloud database pooler (5432 out) | Outbound from the VM |

Change 3100 with `IMAGIO_APP_PORT` and 8100 with `API_GW_HTTP_PORT`/`KONG_HTTP_PORT` in the
Supabase `.env` if they clash with something else.
