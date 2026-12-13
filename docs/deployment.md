# Deploying to Railway

Production runs as **one Railway service** built from the root `Dockerfile`, plus Railway's managed **Postgres**. The Express backend serves the built frontend from the same origin as `/api`, so session cookies are first-party and CORS never comes into play. It works on Railway's default `*.up.railway.app` URL and on a custom domain alike. Photos go to **Cloudflare R2**, email to **Resend**, and errors to **Sentry**, all configured by env vars.

## What's in the repo

| File | Role |
|---|---|
| `Dockerfile` | Multi-stage: full install → `prisma generate` + `vite build` (with `PUBLIC_API_URL` blank = same origin) → slim runtime with production deps only, running as the non-root `bun` user. |
| `.dockerignore` | Keeps local `.env` files out of the image. Otherwise Vite would inline `frontend/.env`'s localhost values into the bundle. |
| `Dockerfile` `CMD` | Runs `prisma migrate deploy` and then starts the server, so every deploy applies its own migrations before it takes traffic. A failed migration exits the container, the health check never passes, and the previous deploy keeps serving. There's no `railway.json`: Railway deprecated that "Config as Code" file, and services created after 2026-08-28 can't use it. The only Railway-side settings are the dashboard ones in step 4b. |
| `backend/src/lib/frontendHosting.ts` | Serves `FRONTEND_DIST_DIR` (set by the Dockerfile) with an SPA fallback, `immutable` caching for fingerprinted `assets/`, `no-cache` for `index.html`/`sw.js`/manifest so installed PWAs pick up deploys, and the Content-Security-Policy. |
| `backend/src/scripts/createSuperAdmin.ts` | `bun run create-super-admin`: creates the platform's super admin, or makes an existing account one. |
| `backend/src/scripts/seedKennels.ts` | `bun run seed-kennels --location <id or slug>`: creates empty, Ready kennels 1–8 in a location; skips any that already exist. |
| `backend/src/scripts/backfillLocationSettings.ts` | `bun run backfill-location-settings`: one-time copy of the old app-wide `NOTIFICATION_TO`/`APP_TIMEZONE` onto existing locations (see [Moving to organizations and locations](#moving-to-organizations-and-locations)). |

## One-time setup

1. **Create the project.** In Railway: *New Project → Deploy from GitHub repo →* this repo. Railway first needs its GitHub App installed with access to the repo; see [`external-services.md`](external-services.md#railway-production-hosting) (and don't confuse it with the "Deploy to Railway" GitHub Action). Railway finds the root `Dockerfile` and builds it. The first deploy will fail until the variables below are set; that's expected.
2. **Add Postgres.** *+ Create → Database → PostgreSQL* in the same project.
3. **Generate a domain.** On the app service: *Settings → Networking → Generate Domain*. A box asks for the port the app listens on; the button stays greyed out until it has a value. Enter **`8080`**, the `PORT` Railway injects (the deploy log shows `Backend listening on http://localhost:8080`). That gives the `*.up.railway.app` URL (ours: `lostdog-production.up.railway.app`) for getting the first deploy working. The real address, `7cornerscats.com`, comes in step 7.

   **Do this before the first deploy.** Until the service has a domain, `${{RAILWAY_PUBLIC_DOMAIN}}` in step 4 is empty, so `BETTER_AUTH_URL` comes out as just `https://` and Better Auth throws `Invalid base URL: https://` on every request. Railway's log only shows a bare "promise rejected" header for this; the full error is in Sentry.
4. **Set the service variables** (*Variables → Raw Editor*). Type these in fresh rather than pasting `backend/.env`/`frontend/.env`: the dev files hold localhost URLs, the dev auth secret, demo seed passwords, and the ngrok origin, none of which belong in production.

   ```bash
   DATABASE_URL=${{Postgres.DATABASE_URL}}        # private network; no egress fees
   BETTER_AUTH_SECRET=                             # openssl rand -base64 32 (a new one, not your dev secret)
   BETTER_AUTH_URL=https://${{RAILWAY_PUBLIC_DOMAIN}}
   FRONTEND_URL=https://${{RAILWAY_PUBLIC_DOMAIN}} # also the link in notification emails
   CLIENT_IP_HEADER=X-Real-IP                      # Railway's edge sends the client IP here, not X-Forwarded-For
   RAILWAY_DEPLOYMENT_DRAINING_SECONDS=15          # lets in-flight uploads finish on redeploy (default is 0)

   S3_ENDPOINT=https://<ACCOUNT_ID>.r2.cloudflarestorage.com
   S3_BUCKET=lostdog-photos                        # the production bucket
   S3_ACCESS_KEY_ID=
   S3_SECRET_ACCESS_KEY=

   RESEND_API_KEY=
   EMAIL_FROM="7 Corners Cats <noreply@7cornerscats.com>"  # no-reply sender; verify 7cornerscats.com in Resend (Domains, DNS records in Cloudflare) first
   # Who gets notification emails, and the time zone in them, are per-location
   # settings in the database, not env vars.

   SENTRY_DSN=                                     # lostdog-server
   PUBLIC_SENTRY_DSN=                              # lostdog-frontend (build-time; inlined into the bundle)
   SENTRY_AUTH_TOKEN=                              # build-time only; uploads source maps, never shipped
   ```

   | Don't set these | Why |
   |---|---|
   | `NODE_ENV`, `FRONTEND_DIST_DIR`, `PORT` | The Dockerfile sets the first two and Railway injects `PORT`. A Railway variable **overrides** the image's `ENV`, so even a blank `NODE_ENV=` would switch off production mode and a blank `FRONTEND_DIST_DIR=` would stop the frontend being served. |
   | `SEED_ADMIN_*`, `SEED_VOLUNTEER_*`, `SEED_SUPER_ADMIN_*` | Demo accounts; production uses `create-super-admin` (step 6) |
| `NOTIFICATION_TO`, `APP_TIMEZONE` | Replaced by per-location settings; only `backfill-location-settings` reads them, once |
   | `TUNNEL_URL`, `TUNNEL_HOST` | Dev-only ngrok settings; `TUNNEL_URL` would make the backend accept sign-ins from that origin |
   | `UPLOADS_DIR` | A non-empty value bypasses the "photos must go to the bucket" guard, so photos would vanish on the next deploy |
   | `PUBLIC_API_URL` | Ignored (the Dockerfile builds with it blank), but misleading if set |
   | `PUBLIC_ENVIRONMENT_LABEL` | Staging only: it shows the TEST banner and hides the site from search engines |
   | `TRUST_PROXY_HOPS` | Replaced by `CLIENT_IP_HEADER` on Railway |

   Reuse from dev: `RESEND_API_KEY`, `EMAIL_FROM`, the Sentry DSNs and `SENTRY_AUTH_TOKEN`. Create new for production: `BETTER_AUTH_SECRET`, the R2 bucket and its token (see [`external-services.md`](external-services.md#cloudflare-r2-photo-storage)). Sentry releases default to `RAILWAY_GIT_COMMIT_SHA` on both sides.
   **4b. Deploy settings** (app service → *Settings → Deploy*), set by hand because they can't live in the repo any more:
   - **Healthcheck Path:** `/api/health`. Without it, Railway sends traffic as soon as the container starts, even if migrations or startup failed.
   - **Restart Policy:** On Failure
   - **Pre-deploy Command:** leave **empty**. The container runs migrations itself; a pre-deploy command would only run them twice.
5. **Deploy.** The build runs, then the container applies migrations (`All migrations have been successfully applied.` in the deploy log) and starts, then the health check gates the switch-over.
6. **Create the super admin.** Install the [Railway CLI](https://docs.railway.com/guides/cli) (`brew install railway`), then `railway login` and `railway link` (pick the project and the app service), and open a shell inside the running container:

   ```bash
   railway ssh
   bun run create-super-admin --email you@example.org --name "Your Name"
   ```

   It prints a one-time random password, which you must replace at first sign-in (or it uses `ADMIN_PASSWORD` if set, after checking it isn't in a known breach). Run with the email of an existing account, it just makes that account a super admin. The super admin then creates each organization and its locations and names their admins, who add everyone else from the Users page. After a location exists, `bun run seed-kennels --location <its id or slug>` creates its empty kennels 1–8 and leaves existing ones alone, so it is safe to re-run. Never run `bun run seed` against production: it creates demo cats and `changeme` accounts.
7. **Move to `7cornerscats.com`.** Follow [`external-services.md`](external-services.md#the-apps-address) to add the domain in Railway and its two records in Cloudflare, which hosts the domain's DNS. Once Railway shows the green check, and not before, change both `BETTER_AUTH_URL` and `FRONTEND_URL` to `https://7cornerscats.com`, written out literally.
   - `${{RAILWAY_PUBLIC_DOMAIN}}` keeps resolving to the railway.app domain even after a custom domain is added. Leaving the reference in place makes sign-in on the custom domain fail with `403 Invalid origin`, while the railway.app address still works.
   - Saving them redeploys. From then on, signing in only works on `7cornerscats.com`, which is intended.
   - Install the app on phones only after this step: an installed PWA is tied to the address it was installed from.
   - The app ran on `app.7cornerscats.com` from Nov 22 to Nov 28, 2026. That address now 301-redirects to the bare domain through a Cloudflare redirect rule.
   - **Next: `biscuitslove.com`.** The platform is moving to `biscuitslove.com` (bought Dec 13, 2026; not set up yet), with `7cornerscats.com` redirecting there. The steps, staging first, are in [`external-services.md`](external-services.md#moving-to-biscuitslovecom-planned).

## Moving to organizations and locations

The `20261213010000_organizations_and_locations` migration (Dec 2026) made the app multi-location: every cat, kennel, report and notification belongs to one location of one organization, and roles are per location. On a database that already has data, the migration itself moves everything into the organization "Lost Dog and Cat Rescue Foundation" and its location "7 Corners", makes every existing user a member there with their old role, and makes old Admins admins of the whole organization. After that deploy, once per environment (production, then staging):

```bash
railway ssh
bun run backfill-location-settings   # copies NOTIFICATION_TO / APP_TIMEZONE onto 7 Corners
bun run create-super-admin --email you@example.org   # your existing account becomes the super admin
```

Then delete the `NOTIFICATION_TO` and `APP_TIMEZONE` variables from Railway. Until recipients are set on a location, its emails wait (they're not lost): the outbox records "No notification email recipients are set for …" on each one and sends them once a recipient is added.

## Password security

- Every password set in the app (by an admin, by the user, or through a reset link) is checked against Have I Been Pwned's breached-password list. Only the first 5 characters of the password's SHA-1 hash are sent. The container needs outbound HTTPS to `api.pwnedpasswords.com`. If that service is down, password changes fail with a "try again" message instead of skipping the check.
- A password an admin sets for someone else is temporary. That user must choose their own at next sign-in.
- "Forgot password?" emails a 1-hour, single-use link through Resend to the user's own address. Resetting signs out all their sessions. It's limited to 5 requests per IP per hour. A deactivated user gets no email, and the form doesn't reveal whether an address has an account.

## Every deploy

Push to `main`. Railway auto-deploys from the connected branch: it builds, starts the new container (which migrates, then listens), runs the health check, switches traffic over, and sends SIGTERM to the old container. Deploys only need checking in the dashboard when one fails: build logs for the Dockerfile stages, deploy logs for the migration output and the app's own startup.

Migrations run before the new code takes traffic while the old version is still serving, so keep them backward compatible (add a column, deploy, then drop the old one in a later deploy).

## Guards and gotchas

- **Photos must not land on the container disk.** It's wiped on every deploy, so `createStorage` refuses to start in production unless all four `S3_*` vars are set (or `UPLOADS_DIR` points at a mounted Railway volume). The startup log line `[storage] using S3-compatible bucket …` confirms the bucket.
- **CSP.** `helmet` sends a Content-Security-Policy allowing only same-origin scripts, plus images from the `S3_ENDPOINT` host (signed thumbnail URLs), `blob:`/`data:` images, and Sentry's `*.sentry.io` ingest. If the frontend starts loading something from a new origin, add it in `contentSecurityPolicyDirectives`, or the browser will block it (check the console for "Refused to …").
- **Rate limiting** (Express's sign-in limiter and Better Auth's own limiter) keys on `CLIENT_IP_HEADER`. Without it, every visitor would share Railway's proxy IP and one person's typos could lock everyone out of sign-in.
- **`PUBLIC_*` vars are build-time.** Changing `PUBLIC_SENTRY_DSN` needs a redeploy, not a restart. The Dockerfile pins `PUBLIC_API_URL` to blank, so the browser always calls its own origin.
- **Bun version** is pinned by `BUN_VERSION` in the `Dockerfile`; bump it alongside your local Bun.

## Rehearsing locally (no Docker needed)

```bash
cd frontend && PUBLIC_API_URL= bun run build && cd ../backend
NODE_ENV=production FRONTEND_DIST_DIR=../frontend/dist PORT=4100 \
  FRONTEND_URL=http://localhost:4100 BETTER_AUTH_URL=http://localhost:4100 \
  UPLOADS_DIR=./uploads bun run start
```

Then open `http://localhost:4100`. Bun also loads `backend/.env`, so this uses your dev database. With Docker installed, `docker build -t lostdog . && docker run --env-file backend/.env -e PORT=4000 -p 4000:4000 lostdog` exercises the real image. In that case, point `DATABASE_URL` at `host.docker.internal` instead of `localhost`.

## Staging environment (internet-reachable test copy)

A second copy of the app for trying changes on real phones and letting testers in, without touching production data. **Live at `https://staging.7cornerscats.com`** (Dec 2, 2026; setup log in [`external-services.md`](external-services.md#how-staging-was-set-up-sandy-dec-2-2026)). It's a Railway **environment** in the same project: an isolated copy of the app service and Postgres, with its own variables, database, and domain. No code changes are needed; everything below is configuration.

1. **Branch.** Create a long-lived `staging` branch from an up-to-date `main` (one that already has the banner/noindex code) and push it. Merge `main` or a feature branch into it to test before it reaches production.
2. **Create the environment.** In the Railway project: environment dropdown (top bar) → *New Environment* → name it `staging`, **Duplicate** production. On the staging app service: *Settings → Source* → set the deploy branch to `staging` (it inherits `main` otherwise, and every push to `main` would deploy both). Its Postgres is a new, empty database; `DATABASE_URL=${{Postgres.DATABASE_URL}}` resolves to it automatically.
3. **Domain.** Duplicating may already have generated a `…-<hash>.up.railway.app` domain under *Settings → Networking*; keep **exactly one** (rename by generating a new one and deleting the old), port **`8080`**. With two, `${{RAILWAY_PUBLIC_DOMAIN}}` matches only one and sign-in fails on the other. Optionally add `staging.7cornerscats.com` later the same way production's domain was added (see [`external-services.md`](external-services.md#the-apps-address)).
4. **Override the copied variables.** Duplicating copies production's values, so these **must** change in the staging environment before it deploys:

   ```bash
   BETTER_AUTH_SECRET=                              # a new one: openssl rand -base64 32
   BETTER_AUTH_URL=https://${{RAILWAY_PUBLIC_DOMAIN}}   # or the literal staging custom domain, once added
   FRONTEND_URL=https://${{RAILWAY_PUBLIC_DOMAIN}}      # same value

   S3_BUCKET=lostdog-photos-staging                 # a separate R2 bucket...
   S3_ACCESS_KEY_ID=                                # ...with its own token, scoped to that bucket only
   S3_SECRET_ACCESS_KEY=

   EMAIL_FROM="7 Corners Cats (TEST) <noreply@7cornerscats.com>"

   SENTRY_ENVIRONMENT=staging                       # same DSNs; issues are tagged "staging"
   PUBLIC_SENTRY_ENVIRONMENT=staging                # build-time, so set it before the first deploy

   PUBLIC_ENVIRONMENT_LABEL=TEST                    # gold "TEST site" banner on every page (build-time),
                                                    # and the server sends noindex + a disallow-all robots.txt
   ```

   Add the last three as new variables (production has none of them). After saving, deploy, and if the result still has no TEST banner, **Redeploy**: the first deploy on Dec 2 was built without the variables.

   The separate bucket matters most: with production's bucket, deleting a photo or report in staging would delete production's files through the storage-delete outbox. Keep `CLIENT_IP_HEADER`, `RAILWAY_DEPLOYMENT_DRAINING_SECONDS`, `RESEND_API_KEY` and the Sentry DSNs as copied (staging's emails count against the same Resend free quota of 100 a day).
5. **Data.** `railway environment staging`, then `railway ssh` into the staging app service, and either:
   - **Demo data:** `SEED_ADMIN_EMAIL=… SEED_ADMIN_PASSWORD=… SEED_VOLUNTEER_EMAIL=… SEED_VOLUNTEER_PASSWORD=… bun run seed` (demo cats and accounts; fine here, **never** on production), or
   - **Clean slate:** `bun run create-super-admin --email … --name …`, then a location and `bun run seed-kennels --location …`, as for production.

   Don't copy the production database in: it holds volunteers' real names and email addresses.
6. **Check it** with the same probes as production (see the end of [Troubleshooting a deploy](#troubleshooting-a-deploy)), using the staging address, and confirm the deploy log shows `[storage] using S3-compatible bucket lostdog-photos-staging`. Submit a test shift report: the email should reach only the staging `NOTIFICATION_TO`. The gold TEST banner should show on the sign-in page and every signed-in page, and `curl -sI https://<staging-host>/api/health | grep -i x-robots-tag` should print `noindex, nofollow`.

**Before running any `railway` CLI command, check which environment it targets** (`railway status`). `railway ssh` into the wrong one and `bun run seed` would put demo accounts into production.

Staging bills like production (usage-based), so it costs little while idle. To pause it, remove the app service's deployment in the staging environment, or delete the environment; production is unaffected either way.

## Troubleshooting a deploy

| Symptom | Cause / fix |
|---|---|
| Deploy log: `NODE_ENV=production needs all four S3_* vars` | An `S3_*` variable is missing, misnamed, on the wrong service, or not yet deployed (click **Deploy** on Railway's staged-changes banner after editing variables) |
| Deploy log: `table public.… does not exist` | Migrations didn't run. The `Dockerfile` `CMD` runs them; check the deploy log starts with `prisma migrate deploy`. (Railway ignores `railway.json` for new services, which is what caused this on the first deploy.) |
| Deploy log ends with `The promise rejected with the reason:` and nothing after | Railway drops the reason. Look it up in Sentry: `sentry issue list foglight-innovations/lostdog-server --period 1h`, then `sentry issue view <ID>` |
| `healthcheck failed … connection refused`, followed by `healthcheck succeeded` | Normal: Railway probes before migrations and startup finish |
| Sign-in fails with `403 Invalid origin` | The browser's address isn't `FRONTEND_URL`. Set it (and `BETTER_AUTH_URL`) to the address people use, written out literally, and deploy |
| **Generate Domain** button greyed out | Enter the port (`8080`) in the box first. Otherwise: a TCP proxy on the service, a limited trial account (verify at railway.com/verify), or a workspace policy |

To check the live site from a terminal: `curl -s https://7cornerscats.com/api/health` should print `{"status":"ok","database":"connected"}`. A sign-in probe with a made-up email should return `401 Invalid email or password` (not `403 Invalid origin`): `curl -s -H "Origin: https://7cornerscats.com" -H "Content-Type: application/json" -d '{"email":"nobody@example.invalid","password":"x-not-real"}' https://7cornerscats.com/api/auth/sign-in/email`.

## Database backups

Railway backs up Postgres as **volume snapshots**, configured on the **Postgres** service (not the app) → **Backups** tab. Scheduled backups are **enabled** (Nov 22, 2026). The schedules and how long each is kept:

| Schedule | Runs | Kept for |
|---|---|---|
| Daily | every 24 hours | 6 days |
| Weekly | every 7 days | about a month |
| Monthly | every 30 days | about 3 months |

Snapshots are incremental and billed at the volume storage rate. **Backup now** on the same tab takes a manual snapshot; take one before any risky migration or bulk data change.

**Restoring replaces production data.** **Restore** on a snapshot mounts it in place of the current volume as a staged change, and clicking **Deploy** redeploys Postgres on it. Anything written after the snapshot is no longer live (the previous volume is kept, unmounted), and newer backups don't carry over. Use it only for real recovery.

**Restore drill (a copy, not production).** To prove the data is restorable without touching production, dump it and restore the dump into a local scratch database. Run this in your own Terminal, not in a chat, because the URL contains the database password:

```bash
# DATABASE_PUBLIC_URL is on the Postgres service's Variables tab (DATABASE_URL only works inside Railway)
pg_dump "<DATABASE_PUBLIC_URL>" --format=custom --no-owner --file=~/lostdog-prod-$(date +%F).dump
createdb lostdog_restore_test
pg_restore --no-owner --dbname=lostdog_restore_test ~/lostdog-prod-*.dump
psql lostdog_restore_test -c 'select email, role from "user";'   # the real accounts should be listed
dropdb lostdog_restore_test
```

- `pg_dump` must be at least the server's Postgres version. If it reports a version mismatch, install the matching one, e.g. `brew install postgresql@18`.
- The `.dump` file holds users' password hashes. Delete it afterwards, or keep it encrypted as an off-site copy.

**What these backups don't cover:**
- **Photos.** They're in R2, which has no versioning, so a deleted object is gone. An off-site copy (e.g. a scheduled `rclone sync` to a second bucket) is deliberately deferred for now (Nov 22, 2026).
- **Deleting the Postgres service or its volume.** That deletes its snapshots too. A periodic `pg_dump` like the one above is the protection against that.

## Still to do (Phase 9)

- Run the restore drill above once and record the result in [`external-services.md`](external-services.md#railway-production-hosting).
- Move to `biscuitslove.com` ([steps](external-services.md#moving-to-biscuitslovecom-planned)), before volunteers install the app, so nobody has to reinstall.
- At launch: set 7 Corners' email recipients to the Google Group (Email settings), then have volunteers install the app from the new address (send them [`install-app.md`](install-app.md), updated for it).
