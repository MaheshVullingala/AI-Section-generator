# Run Imagio on the RHEL 9 VM, with its own database

Settings, database, sign-in, AI calls, storage, commands and ports on one page:
[`docs/SETUP.md`](../../docs/SETUP.md). What the app does and its schema: [`docs/README.md`](../../docs/README.md).

Imagio gets its own slim Supabase stack (database, sign-in, data API, image storage and
Studio) next to content-intake's, plus the Imagio app, all as containers. Nothing is shared
with content-intake: separate containers, database, accounts and ports.

| Piece | Container | Listens on |
|---|---|---|
| Postgres 17 | `imagio-db` | inside the stack only |
| Sign-in (GoTrue) | `imagio-auth` | inside the stack only |
| Data API (PostgREST) | `imagio-rest` | inside the stack only |
| Image storage | `imagio-storage`, `imagio-imgproxy` | inside the stack only |
| Studio + its helper | `imagio-studio`, `imagio-meta` | through the API gateway |
| API gateway | `imagio-api-gw` | `127.0.0.1:8100` |
| Imagio app | `imagio-app` | `127.0.0.1:3100` |

nginx publishes the app and the API gateway on two host names. Expect about 1.5 to 2 GB of
RAM for the whole set. Realtime, edge functions and the connection pooler are left off,
because Imagio doesn't use them.

Commands are for **Podman** (RHEL 9's container tool). They also work with Docker if you
swap `podman` for `docker`.

## Before you start

- About 2 GB of free RAM and 5 GB of disk.
- Podman 4.4 or newer (`podman --version`; RHEL 9 ships 5.x) and a compose tool:
  `podman compose version` must work. If it says no compose provider was found, install
  one: `sudo dnf install -y epel-release && sudo dnf install -y podman-compose`.
- git, openssl and tar on the VM.
- On your Windows PC: git, to pack the app bundle (see step 1).
- Two host names that point at the VM, for example `imagio.example.com` (the app) and
  `imagio-api.example.com` (its Supabase API), with TLS certificates.
- The VM can reach `api.anthropic.com` over HTTPS (Imagio's AI service), and, for the
  one-time data copy, Imagio's Supabase cloud project.
- No mail server: Imagio sends no email. People request access in the app, an admin approves
  them on the Admin page and passes on a one-time 6-digit setup code by hand.

## 0. Rootful or rootless: run Imagio like content-intake

Podman runs containers either as root (**rootful**, commands start with `sudo podman`) or
as your own user (**rootless**, plain `podman`). Run Imagio the same way content-intake
already runs, so both stacks behave alike. To see which:

```bash
podman ps --format '{{.Names}}' | grep supabase        # names listed: rootless
sudo podman ps --format '{{.Names}}' | grep supabase   # names listed: rootful
```

- **Rootless**: use every command below as written. Run them as the user that runs
  content-intake.
- **Rootful**: put `sudo` in front of every `podman` and `podman compose` command below, and
  run the copy script as `sudo OLD_DB_URL='...' bash ...`.

Ports 8100 and 3100 are above 1024, so rootless needs no extra setup for them.

## 1. Get the files

The VM never gets the git repository. It gets a bundle that holds only what it needs to
build and run Imagio: no git history and no developer files (coding-assistant notes, CI,
Vercel settings, tests, editor settings, old SQL scripts, the developer README, this
packing script). `make-vm-bundle.ps1` builds it.

On your Windows PC, in PowerShell, from the folder where you saved `make-vm-bundle.ps1`
(it's in `deploy/vm/` of the repo):

```powershell
powershell -ExecutionPolicy Bypass -File .\make-vm-bundle.ps1
scp .\imagio-vm.tar.gz you@your-vm:/tmp/
```

The script makes a fresh copy of `main` from GitHub in a temp folder (git may ask you to sign
in), packs `imagio-vm.tar.gz` and deletes the temp folder. Add `-Branch <name>` to pack
another branch.

Then on the VM:

```bash
sudo mkdir -p /opt/imagio && sudo chown "$USER" /opt/imagio
tar -xzf /tmp/imagio-vm.tar.gz -C /opt/imagio      # creates /opt/imagio/app
git clone --depth 1 https://github.com/supabase/supabase /tmp/supabase-src
cp -r /tmp/supabase-src/docker /opt/imagio/supabase
rm -rf /tmp/supabase-src
cp /opt/imagio/app/deploy/vm/docker-compose.imagio.yml /opt/imagio/supabase/
cp /opt/imagio/app/deploy/vm/imagio-app.env.example /opt/imagio/supabase/imagio-app.env
cd /opt/imagio/supabase
cp .env.example .env
sh utils/generate-keys.sh --update-env    # fresh secrets and API keys, written into .env
```

## 2. Edit `/opt/imagio/supabase/.env`

Set these (leave the rest as generated):

```ini
# Only nginx talks to the gateway
API_GW_HTTP_PORT=127.0.0.1:8100
KONG_HTTP_PORT=127.0.0.1:8100

SUPABASE_PUBLIC_URL=https://imagio-api.example.com
API_EXTERNAL_URL=https://imagio-api.example.com/auth/v1
SITE_URL=https://imagio.example.com
ADDITIONAL_REDIRECT_URLS=https://imagio.example.com/**

# Imagio's tables live in the section_gen schema
PGRST_DB_SCHEMAS=public,storage,graphql_public,section_gen

# Email + password accounts that only the app's Admin page creates. No email is sent,
# so leave the SMTP_* values as they are.
DISABLE_SIGNUP=true
ENABLE_EMAIL_SIGNUP=true
ENABLE_EMAIL_AUTOCONFIRM=true
ENABLE_PHONE_SIGNUP=false
ENABLE_ANONYMOUS_USERS=false

STUDIO_DEFAULT_ORGANIZATION=Imagio
STUDIO_DEFAULT_PROJECT=Imagio
DASHBOARD_USERNAME=imagio-admin
DASHBOARD_PASSWORD=<a long password>   # Studio login at https://imagio-api.example.com
```

Put the AI service's API key and the service role key in `/opt/imagio/supabase/imagio-app.env`. The
app's server uses the service role key only for admin actions (creating accounts and setup
codes); it never reaches the browser.

```ini
ANTHROPIC_API_KEY=<the key JEDAI expects>
ANTHROPIC_BASE_URL=<JEDAI's address>        # leave out to call the Anthropic API directly
SUPABASE_SERVICE_ROLE_KEY=<SERVICE_ROLE_KEY from .env>
```

Keep both files private (`chmod 600 .env imagio-app.env`).

## 3. Start the database stack

```bash
cd /opt/imagio/supabase
podman compose -p imagio -f docker-compose.yml -f docker-compose.imagio.yml \
  up -d db auth rest storage imgproxy meta studio api-gw
podman ps --filter name=imagio       # wait until imagio-db shows "(healthy)"
```

If a service exits because the database wasn't ready yet, `restart: always` starts it again
within seconds. Run the same `up -d` line once more if anything still shows "Exited".

## 4. Create Imagio's tables

Run every file in `supabase/migrations/`, in name order:

```bash
for f in /opt/imagio/app/supabase/migrations/*.sql; do
  podman exec -i imagio-db psql -U postgres -v ON_ERROR_STOP=1 < "$f"
done
podman restart imagio-rest           # so the API sees the new schema
```

## 5. Copy the data from the cloud project (one time)

Imagio's data lives in the Supabase cloud project **imagio** today. In its dashboard, open
**Connect** and copy the **Session pooler** connection string, with the database password
filled in (Project Settings > Database can reset it if you don't have it). Then:

```bash
cd /opt/imagio/supabase
OLD_DB_URL='postgresql://postgres.pgofjpabbdcmopyaidnq:<password>@<pooler-host>:5432/postgres' \
  bash /opt/imagio/app/deploy/vm/copy-data.sh
```

It only reads from the cloud project. It copies the Imagio members' accounts (same
passwords), every Imagio table and the Admin settings, then prints row counts. It refuses to run
twice into a database that already has data.

## 6. Build and start the app

The browser needs the API address and the public key at build time. `ANON_KEY` is in `.env`.

```bash
cd /opt/imagio/app
podman build -t localhost/imagio:latest \
  --build-arg NEXT_PUBLIC_SUPABASE_URL=https://imagio-api.example.com \
  --build-arg NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="$(grep '^ANON_KEY=' /opt/imagio/supabase/.env | cut -d= -f2-)" .
cd /opt/imagio/supabase
podman compose -p imagio -f docker-compose.yml -f docker-compose.imagio.yml up -d app
podman logs -f imagio-app            # "Ready" means it's up; Ctrl+C to stop watching
```

## 7. nginx

Copy `deploy/vm/imagio.nginx.conf` to `/etc/nginx/conf.d/imagio.conf`, set the host names and
certificate paths, then:

```bash
sudo setsebool -P httpd_can_network_connect 1   # SELinux: let nginx reach the containers
sudo nginx -t && sudo systemctl reload nginx
```

## 8. Start on boot

Every Imagio container has `restart: always`. Podman's own `podman-restart.service` starts
such containers after a reboot; turn it on once (skip if content-intake already did):

- **Rootless**:
  ```bash
  sudo loginctl enable-linger "$USER"          # keep your containers running without a login
  systemctl --user enable --now podman-restart.service
  ```
- **Rootful**:
  ```bash
  sudo systemctl enable --now podman-restart.service
  ```

Test it with `sudo reboot`, then `podman ps --filter name=imagio` (with `sudo` if rootful).
Quadlet units (`.container` files under `~/.config/containers/systemd/`) are the other way to
do this, but a compose stack is simpler to keep in step with Supabase's updates.

## 9. Check it

1. Open `https://imagio.example.com` and sign in with your existing Imagio account.
2. Open the CDNS project and a section; generate something small.
3. In Studio (`https://imagio-api.example.com`), Table editor > section_gen shows the data.

## Everyday jobs

- **New people**: they click "Request access" on the sign-in page. In Imagio, Admin > Access
  requests > Approve shows a 6-digit setup code once; send it to them yourself. They choose
  "I have a setup code" and set a password. Admin > Members can also add someone directly,
  change roles, issue a new code (forgotten password) or remove access.
- **Settings**: Admin > Settings sets which email domains may request access, how long codes last and
  after how many idle minutes people are signed out (15 by default, open work is saved first).
- **Update the app**: on your PC, run `make-vm-bundle.ps1` again and `scp` the new
  `imagio-vm.tar.gz` to `/tmp/` on the VM. On the VM, replace the app folder and rebuild:
  `rm -rf /opt/imagio/app`, `tar -xzf /tmp/imagio-vm.tar.gz -C /opt/imagio`, step 6 again, then
  `podman compose -p imagio -f docker-compose.yml -f docker-compose.imagio.yml up -d app`.
  If an update adds a new file under `supabase/migrations/`, run that one file like in
  step 4 first (only the new one, not the whole folder), then `podman restart imagio-rest`.
- **Backup** (daily cron is a good idea):
  `podman exec imagio-db pg_dump -U postgres -Fc postgres > /opt/imagio/backups/imagio-$(date +%F).dump`
  (also copy `/opt/imagio/supabase/volumes/storage`, which holds uploaded images)
- **Status and logs**: `podman ps --filter name=imagio`, `podman logs -f imagio-app`.
- **Restart after a reboot**: automatic once step 8 is done.

## Podman troubleshooting

- **"short-name resolution enforced but cannot prompt"** or a prompt asking which registry:
  pick `docker.io`. The app's Dockerfile already uses full names (`docker.io/library/node`).
- **`podman compose` says no compose provider**: install podman-compose (see Before you start).
- **"permission denied" on files under `volumes/`**: the stack was started rootful once and
  rootless later (or the other way round). Stick to one; fix ownership with
  `sudo chown -R "$USER" /opt/imagio/supabase/volumes` for rootless.
- **nginx gives 502**: check `podman ps --filter name=imagio` (with `sudo` if rootful) and
  `sudo setsebool -P httpd_can_network_connect 1`.
- **Containers gone after a reboot**: step 8 wasn't done, or (rootless) linger is off:
  `loginctl show-user "$USER" | grep Linger` should say `yes`.

## After the move

Run the app on the VM for a while next to the cloud copy. Data written in the cloud app after
step 5 isn't copied, so tell the team to switch to the VM address once it's checked. When
you're happy, the cloud project **imagio** (and the old `section_gen` schema in
content-intake's cloud project) can be paused or removed. That's a separate, deliberate step.
