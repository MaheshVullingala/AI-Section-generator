# Imagio

_Imagination to experience._

Imagio is an internal tool for designing interactive website sections. Load a design system,
describe the section you need, get three different designs, refine the one you like, check it
at your own breakpoints, then copy the code or download HTML for any website or CMS.
Approved designs become templates that the rest of the team fills with their own content.

This document covers what the app does, how it is built and how its database is laid out.
For setting it up (settings, database, sign-in, AI, storage, commands, ports), see
[SETUP.md](SETUP.md). For the full VM walk-through, see [`deploy/vm/README.md`](../deploy/vm/README.md).

- [Features](#features)
- [Roles and sign-in](#roles-and-sign-in)
- [Architecture](#architecture)
- [Configuration](#configuration)
- [Database](#database)
- [Code layout](#code-layout)

## Features

| Page | Who | What it does |
|---|---|---|
| Home `/` | everyone | Start from a prompt, open recent projects and sections, with tabs for each workspace, Personal and Shared with me. Users see the template gallery instead. |
| Project `/p/[id]` | design team | All sections and pages of one site or brand. |
| Project settings `/p/[id]/settings` | design team | Six tabs with live examples: Basics (workspace, business, brand notes), Colors, Typography (fonts, type scale), Spacing and shape, Breakpoints, Brand and defaults (brand elements, accessibility target, CMS). Import adds JSON or CSS tokens and shows what changes first. One Save covers every tab. |
| Section workspace `/s/[id]` | design team | Chat on the left (text, reference images, links, brand elements), three designs on the right. Pick one to open the visual editor. |
| Review `/review`, `/review/[id]` | design team | Turn a finished section into a template: choose the editable parts, test as a user. Approvers and admins approve. |
| Templates `/templates` | everyone | Gallery of approved templates. |
| Fill `/f/[id]` | everyone | Fill a template with your own text, images, links and items; layout and styles stay locked. Export or copy the code. |
| PDF to HTML `/pdf` | design team | Convert a PDF (for example a datasheet) into an on-brand web page using a template. |
| Interactive visual `/p/<project>/kit` | design team | Tick **Interactive visual** under the prompt of a new section (or on Home) to see a live example of each kind. Imagio suggests one from the words in the prompt. **Block diagram** turns a picture of a flat diagram, or a list of boxes, into live boxes and arrows, which you check on this page before saving. **Interactive image** opens the Image studio with the picture and saves into the same section. |
| Image studio `/images` | design team | **Thumbnails**: make video thumbnails (including from a Vidyard ID). **Interactive images**: upload a picture, let Imagio find its parts and turn them into hotspots with effects. **Upscale**: make a small picture 2x or 4x larger; Interactive images offers it too when a picture is under 1200 px. |
| Brand library `/brand` | design team | Preview the brand elements (cube cluster, arrow field, hex corner) and their motions; recolour and favourite them. |
| Usage `/usage` | everyone | Your AI spend this month. Admins also see the team budget, people, requests for more and spend by job and model. |
| Admin `/admin` | admins | Access requests, members, roles and the Can approve switch, workspaces, setup codes, budgets, app settings. |

### Designing a section

1. **Chat.** Describe the section, attach reference images and links, and optionally pick
   brand elements. Imagio reads the links, asks up to three questions only if something
   essential is missing, then writes a brief.
2. **Choose.** Three designs are generated in parallel, each in a different creative direction
   (subtle, expressive, rich motion). Ask for three new options any time.
3. **Edit and refine.** The chosen design opens in the visual editor: click an element to edit
   its text, attributes and styles per breakpoint, or ask Imagio to change just that element.
   Undo/redo, versions and a *Try it* mode for the interactions.
4. **Check.** A quick static check flags unscoped CSS, missing focus styles, missing
   reduced-motion handling and requested interactions that weren't built. One click fixes them.
5. **Export.** Preview at each breakpoint, then copy the code or download HTML.

### What the exported code looks like

Each section is one `<section>` element with scoped CSS (every selector starts with the
section's own root class) and optional vanilla JavaScript in an IIFE. It uses the design
system tokens as CSS variables, is mobile-first with `min-width` media queries at the
project's breakpoints, and respects `prefers-reduced-motion`. No frameworks or external
libraries, so it pastes into WordPress, Webflow, Shopify, HubSpot or plain HTML.

### Templates

1. Someone on the design team clicks **Send for review** in a section's workspace. Imagio drafts the editable
   parts: text (with character limits), images, icons, links and buttons, repeatable items
   (cards, tabs and panels, list items), the background and the animation style.
2. The reviewer adjusts them, picks which backgrounds and animation styles users may choose,
   tests the template as a user and approves (approvers and admins only; others can comment). Approving publishes a template; sending the
   section again later publishes a new version.
3. Users fill templates. A filled section stays on the version it started from; when a newer
   version is approved they see *Update available* and their content carries over.

### AI usage and budgets

Every AI request is logged with its tokens and estimated cost. Each person has a monthly
allowance in USD set by role (Web Designer, Web Developer and User $10, Admin no limit by default), plus a team budget
($200 by default). The app warns at 70% and 90%; at 100% AI requests pause and the person can
send **Request more**, which an admin approves or declines on the Usage page.

## Roles and sign-in

- **Admin**: everything: designs sections, reviews and approves templates, runs the Admin page
  (members, roles, workspaces, budgets).
- **Web Designer** and **Web Developer** (the design team, with admins): design sections,
  work on projects, use the studios and review, without the Admin page. An admin can turn on
  **Can approve** for any of them so they can approve templates, from every workspace.
- **User**: fills approved templates and copies the code. Users never trigger AI requests.

The design team can switch to **View as user** to see the app the way users do.

**Workspaces.** Admins create workspaces (Web Design and Web Dev to start) and add design-team
members on Admin > Workspaces. Each project belongs to one workspace, and all its members
can open and edit it; sections follow their project. A project with no workspace is the
creator's Personal project. **Share** on a project gives one more person viewer or editor
access. Users' filled templates are private until they share them the same way.

Accounts are email + password in Imagio's own Supabase sign-in service. No email is ever sent:

1. A new person clicks **Request access** on the sign-in page (only email domains listed in
   Admin > Settings are accepted, `cadence.com` by default).
2. An admin approves the request on **Admin > Access requests**. Imagio shows a one-time
   6-digit setup code once.
3. The admin sends the code to the person by hand. They choose **I have a setup code**, enter
   it and set a password. From then on they sign in with their password.

Codes expire after the number of days set in Admin > Settings (7 by default) and only a hash
of each code is stored. A forgotten password is handled the same way: Admin > Members >
issue a new code.

After 15 minutes without activity people are signed out (Admin > Settings changes the time). Open
work is saved first. If something can't be saved, it stays on the page behind the sign-in screen and
is saved when the same person signs in again.

## Architecture

```
 Browser ──HTTPS──> nginx ──> Imagio app (Next.js, port 3100) ──HTTPS──> JEDAI (AI gateway)
    │                                │
    │                                └──(service role, admin actions only)──┐
    └──HTTPS──> nginx ──> Supabase API gateway (port 8100) ─────────────────┤
                            ├─ Auth (sign-in)                               │
                            ├─ REST (PostgREST, section_gen schema)         │
                            ├─ Storage (forma-images bucket)                │
                            └─ Studio (database admin UI)                   │
                                        └──────────> Postgres <─────────────┘
```

- **App**: a Next.js 16 server (React 19, TypeScript, Tailwind). The browser reads and writes
  projects, sections, templates and fills directly through Supabase's REST API, protected by
  row-level security. The server routes under `src/app/api/` handle the AI requests and the
  admin-only actions.
- **AI**: all AI requests go through one server module using the Anthropic SDK. The API key
  never reaches the browser. Designs and refinements use a mid-size model, the chat brief and
  light jobs a small fast model, and the optional **Premium** tick the largest model. Prompt
  caching keeps repeat context cheap; refinements return only the changed elements.
- **Scenes, not raw HTML**: the AI returns a *scene*, a JSON tree of elements with styles (base,
  per breakpoint, hover, focus, active) and behaviours. A compiler turns it into scoped HTML
  and CSS plus a small runtime that powers reveal, tabs, accordion, carousel, toggle, counter,
  modal, filter, before/after and parallax, with keyboard support, ARIA and reduced-motion
  handling. The visual editor edits the scene, so every change compiles to the same clean output.
- **Database**: self-hosted Supabase (Postgres 17, Auth, PostgREST, Storage, Studio) in its own
  `imagio-*` containers. Imagio's tables live in the `section_gen` schema.

## Configuration

Build-time (baked into the browser bundle, passed as `podman build --build-arg` values):

| Variable | What |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Public address of the Supabase API gateway, e.g. `https://imagio-api.example.com` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | The `ANON_KEY` from the Supabase `.env` |

Run-time (server only, in `imagio-app.env`):

| Variable | What |
|---|---|
| `ANTHROPIC_API_KEY` | Key for the AI service |
| `ANTHROPIC_BASE_URL` | Address of the AI gateway; on the VM, JEDAI's address. Left out, the Anthropic API is used |
| `SUPABASE_SERVICE_ROLE_KEY` | The `SERVICE_ROLE_KEY` from the Supabase `.env`; used only for admin actions and setup codes |

Optional model and effort overrides are read by the AI module in `src/lib/`; the defaults
need no setting.

## Database

Everything is created by the migrations, run in name order:
[`20261212000000_imagio_schema.sql`](../supabase/migrations/20261212000000_imagio_schema.sql) (base schema) and
[`20261216000000_team_roles_workspaces.sql`](../supabase/migrations/20261216000000_team_roles_workspaces.sql) (roles, workspaces, sharing) and
[`20261230000000_access_and_budget_fixes.sql`](../supabase/migrations/20261230000000_access_and_budget_fixes.sql) (tighter access and budget rules, idle sign-out setting).
The `section_gen` schema must be exposed to the API (`PGRST_DB_SCHEMAS` in the Supabase `.env`).

### Tables

Content tables keep the full object as JSON in `data`, with a few columns pulled out for
sorting, filtering and access rules.

| Table | Holds | Key columns |
|---|---|---|
| `projects` | A site or brand: name, business type, design system, breakpoints, defaults, PDF templates (in `data`) | `id`, `kind` (`project` or `blank`), `name`, `data`, `workspace_id` → workspaces (null = Personal), `created_by`, `updated_by`, timestamps |
| `sections` | One section or page: chat messages, latest three options, saved versions of the chosen design (scenes), review state (in `data`) | `id` (also the section's CSS root class), `project_id` → projects (cascade delete), `title`, `data` |
| `templates` | Approved templates: editable slots, versions, allowed backgrounds and animations | `id`, `title`, `status` (`approved` or `retired`), `project_id`, `data` |
| `fills` | A user's filled-in copy of a template | `id`, `template_id` → templates, `title`, `data`, `created_by` (owner) |
| `allowed_emails` | The access list. A person is a member if their email matches a pattern (a `%` at the start means anything, so `%@cadence.com` works; elsewhere `%` and `_` are ordinary characters) | `pattern` |
| `user_roles` | Role, Can approve switch and optional personal monthly allowance per email | `email`, `role` → role_allowances, `can_approve`, `monthly_usd` |
| `role_allowances` | Monthly allowance per role (`null` = no limit) | `role` (`admin`, `designer`, `developer`, `user`), `monthly_usd`, `description` |
| `workspaces` | Team workspaces that own projects | `id`, `name` (unique) |
| `workspace_members` | Who is in each workspace | `workspace_id` → workspaces, `email` |
| `project_shares` | A project shared with one person | `project_id` → projects, `email`, `access` (`view`, `edit`) |
| `fill_shares` | A filled template shared with one person | `fill_id` → fills, `email`, `access` (`view`, `edit`) |
| `budget_settings` | Single row: team monthly budget and warning thresholds | `team_monthly_usd` (200), `warn_at` ({0.7, 0.9}) |
| `app_settings` | Single row: who may request access, how long setup codes last and when idle people are signed out | `allowed_domains` ({cadence.com}), `code_valid_days` (7), `idle_minutes` (15) |
| `access_requests` | Sign-up requests from the sign-in page | `email`, `name`, `note`, `status` (`pending`, `approved`, `declined`), `decided_by`, `decided_at` |
| `setup_codes` | Hashed one-time setup codes; server only | `email`, `code_hash`, `expires_at`, `attempts` |
| `usage_events` | One row per AI request | `user_id`, `email`, `project_id`, `section_id`, `label`, `model`, `premium`, token counts, `cost_usd`, `cache_savings_usd` |
| `allowance_requests` | "Request more" asks and their decisions | `user_id`, `month`, `amount_usd`, `status`, `approved_usd`, `decided_by` |

Triggers on `projects`, `sections`, `templates` and `fills` set `updated_at` and `updated_by`
on every update.

### Functions

| Function | Who may call | What |
|---|---|---|
| `my_email()` | signed in | The caller's email, lower-cased |
| `is_member()` | signed in | Caller's email matches `allowed_emails` |
| `is_admin()` | signed in | Member with role `admin` |
| `my_role()`, `is_maker()`, `can_approve()` | signed in | The caller's role; whether they're on the design team (admin, designer, developer); whether they can approve templates |
| `my_profile()` | signed in | Role, flags and workspaces in one call (used at sign-in) |
| `project_access(id)`, `fill_access(id)` | signed in | `edit`, `view` or null for the caller; also as computed columns `project_my_access`, `fill_my_access` |
| `team_people()` | signed in | Everyone with a role, for the Share dialog |
| `my_allowance()` | signed in | This month's limit, spend, extra and pending amounts |
| `record_usage(...)` | signed in | Adds a `usage_events` row for the caller |
| `request_more(amount, note)` | signed in | Asks for extra allowance (one pending request a month) |
| `decide_request(id, approve, amount)` | admins | Approves or declines a request |
| `usage_by_person(month)` | admins | Spend, calls and limit per person for a month |
| `request_access(email, name, note)` | anyone | The sign-in page's Request access; checks the allowed domains |
| `auth_user_id(email)` | server only | Account id for an email, used by the setup-code check |

### Access rules (row-level security)

Row-level security is on for every table.

- `projects`: the design team reads and edits projects in their workspaces, their own Personal
  ones and ones shared with them (viewers read only). Admins reach all. Owners, workspace
  members and admins delete. The owner (`created_by`) never changes on update.
- `sections`: follow their project. Approvers can also read and update any section in review.
- `templates`: the design team reads all; approvers and admins publish and retire; members read approved ones.
- `fills`: members create their own; the owner, admins and people it's shared with read; the
  owner, admins and share editors update; the owner or an admin deletes.
- `workspaces`, `workspace_members`: the design team reads; admins change.
- `project_shares`: anyone who can open the project reads; editors change. `fill_shares`: the
  owner or an admin changes; the person shared with reads their row.
- `user_roles`: you read your own row; admins read and write all.
- `role_allowances`, `budget_settings`: members read; admins change.
- `app_settings`, `access_requests`: admins only.
- `usage_events`, `allowance_requests`: you read your own; admins read all. Rows are only
  added through the functions above.
- `allowed_emails`, `setup_codes`: no policies, so no one can reach them through the API.
  `allowed_emails` is managed by the server (Admin page) or in SQL; `setup_codes` by the server only.

### Storage

Public bucket `forma-images` (images up to 5 MB: JPEG, PNG, WebP, GIF). Members upload into a
folder named after their user id; the owner or an admin can delete.

## Code layout

```
src/app/                 pages (see Features) and server routes
src/app/api/chat         one chat turn: questions, brief and designs, or a refinement
src/app/api/refine       apply a change request to the current design
src/app/api/enhance      improve a prompt before sending it
src/app/api/template-slots   improve a template's editable fields during review
src/app/api/image-regions    find the parts of an uploaded image (interactive images)
src/app/api/pdf-extract  read PDF pages into blocks;  pdf-template: design a PDF template
src/app/api/admin, auth  access requests, members, setup codes, setup-code sign-in
src/app/api/vidyard-thumb    fetch a Vidyard thumbnail for the thumbnail tool
src/lib/scene/           scene types, compiler, runtime, validation, editor operations
src/lib/server/          design generation, refinement, member and admin checks, usage
src/lib/template/        template types, slot drafting, applying content, review workflow
src/lib/brand/           brand elements, motions and colours
src/lib/kit/                 interactive visuals: suggest a kind, read the text, build the block diagram, lay it out as a scene
src/lib/pdf/, interactive/, thumbs/   PDF to HTML, interactive images, thumbnails
src/lib/storage.ts       reads and writes projects, sections, templates and fills
src/lib/prompts.ts       AI instructions and prompt builders
src/components/          app pages, visual editor, template review and fill, PDF studio
supabase/migrations/     the database schema
deploy/vm/               VM install guide, compose file, nginx config, data copy script
```
