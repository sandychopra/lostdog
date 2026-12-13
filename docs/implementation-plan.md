# Implementation Plan

Based on `project-scope.md` and `Tech-Stack.md`. Tasks are grouped into phases; each phase should leave the app in a working, demoable state.

## Ordering rationale

The phases follow the dependency chain in the data model, not the feature list order in the scope doc:

1. **Foundations and auth come first** because every other feature needs a working dev environment, a database connection, and a logged-in user with a role before it can be built or tested.
2. **Cat & Kennel roster comes before Shift Reports**, even though the scope doc calls the shift report "the largest and most frequent" feature, because a ShiftReport's CatEntry references a persistent Cat or Group — there's nothing to reference until the roster exists. Building reports first would mean building throwaway cat/kennel stand-ins twice.
3. **Shift Reports come before Status & Announcements** because announcements are largely side effects of roster state changes (adoption, return-to-RCC, checklist completion) — it's easier to build and test those transitions once the roster has real reports and history behind it, and because shift reports are the primary volunteer-facing win to validate early.
4. **Reporting/lookup comes after both** because it's a read layer over ShiftReport + Announcement data — there's nothing meaningful to search or view per-cat until that data exists.
5. **Email notifications come after Announcements**, since each email is triggered by the same events that create an announcement — building the trigger logic once, in one place, avoids duplicating the "what happened" logic between the in-app and email paths.
6. **PWA polish and Deployment are pushed later on purpose**, aside from a minimal local Docker setup in Phase 0 needed for day-to-day development — no point tuning installability, offline-tolerant UI, or production infra until the features it needs to serve exist.
7. **QA/launch is last** and deliberately includes a pilot run with real volunteers before fully retiring the email-based workflow.

---

## Phase 0 — Project foundations
Goal: a running local dev environment, empty but wired end-to-end.
Status: Done

- Scaffold the Bun workspace monorepo (`backend/`, `frontend/`, `shared/`)
- Frontend: React + TypeScript with Vite, Tailwind CSS, and React Router
- Backend: Express app run directly by Bun
- Local Docker Compose for Postgres only (backend/frontend run natively)
- Prisma connected to local Postgres
- Environment variable handling (`.env`, `.env.example`) for both apps
- Health-check endpoint, called from the frontend
- ESLint and Prettier for both apps

## Phase 1 — Data model
Goal: the full schema exists and is migratable; no UI yet.
Status: Done

- `snake_case` column naming via `@map` on all tables, including the Better Auth ones
- Schema: `User`, `Cat`, `Group`, `Kennel`, `Litter`
- Schema: `ShiftReport`, `CatEntry`, `Photo`
- Schema: `MeetAndGreet`
- Schema: `KennelPrepChecklist`, `ChecklistAction`
- Schema: `Announcement`, `SignTask`, `KennelMoveRequest`
- Schema: `Session` (database-backed auth sessions)
- Initial migration
- Seed script with representative dev data

## Phase 2 — Authentication & user management
Goal: users can log in, are gated by role, and Admins manage the full user lifecycle.
Status: Done

- Email/password login via Better Auth (sign-up disabled)
- Database-backed sessions with validation middleware
- Logout
- Admin user CRUD: create (Volunteer or Admin), list, edit, deactivate/reactivate (not your own account)
- Role guards for Volunteer vs Admin routes
- Deleted users can't log in
- Frontend: login screen
- Frontend: Admin user-management screens
- Frontend: route guarding by auth state and role

## Phase 3 — Cat & Kennel roster
Goal: Admins can manage the roster that everything else references.
Status: Done

- Kennel CRUD with state (`ready` / `occupied` / `needs reset`); Volunteers read, Admins write
- Cat CRUD with all intake fields
- Group creation (paired/multi-cat intake into one kennel)
- Group dissolve (a Group left with one Cat becomes Individual)
- Group bonded-pair flag (Admin-set, two-Cat Groups only, informational)
- Litter/sibling tagging (Admin-set, independent of Group/kennel)
- Dewormer due/given toggle
- Frontend: cat list, kennel list, intake form, Group and Litter forms
- Frontend: kennel, dewormer, probiotic, pickup and sibling info shown inline on each roster row

## Phase 4 — Shift reports (core feature)
Goal: volunteers can fully replace the shift-report email.
Status: Done

- ShiftReport CRUD with shift-level fields (cleaning, supplies, notes, play notes with cat tags, split-shift flag)
- CatEntry, individual variant
- CatEntry, group variant (shared fields plus per-cat fields)
- Probiotic "last given" derived from CatEntry history
- Photo upload to S3-compatible storage (local disk in dev), with cat tags and original files kept
- Edit a Photo's cat tags (uploader or Admin)
- MeetAndGreet CRUD, repeatable within a report
- Permissions: author edits, Admin deletes
- Kennels-reset list on submit sets those Kennels to `ready`
- Kennels-flagged list on submit sets those Kennels to `needs reset`
- Dewormer-given in a CatEntry clears the Cat's dewormer-due flag
- Frontend: report creation flow with repeatable cat entries and meet-and-greets
- Frontend: fecal score and food amount pickers
- Frontend: photo capture/upload with optional cat tags
- Frontend: read-only kennel-status summary
- Frontend: kennels reset and kennels flagged multi-selects
- Frontend: repeatable Play Groups (cats plus a note)
- Frontend: roster "Overdue" indicator for probiotics after 24h

## Phase 5 — Status & announcements
Goal: cat/kennel state transitions are structured, not free text, and surface as announcements.
Status: Done

- Cat status transitions: `available` → `pending adoption` → `adopted` → `picked up`; `available` → `adopted` directly; pending or adopted can fall back to `available`
- Pickup date/time on pending adoption, reschedulable
- `adopted` → `picked up` is the one change a Volunteer can make, via Confirm pickup; it marks the kennel `needs reset`
- Confirm pickup from a shift report
- Kennel `planned` state (Admin-set)
- SignTask auto-created on status change, with superseding/cancel rules
- Check off a SignTask from a shift report
- "Returned to RCC" action (deactivates the cat, marks the kennel `needs reset`, optional Admin-only reason)
- Admin sets/clears a Cat's `needs-probiotic` flag
- Announcement created on each triggering event
- KennelPrepChecklist with ordered ChecklistActions (Admin-only)
- Checklist check-off from a shift report, enforced in order
- Announcement resolution rules per type
- KennelMoveRequest creation (Admin-only), with cancel
- Check off a KennelMoveRequest from a shift report (performs the move)
- Frontend: Admin status-change and return-to-RCC controls
- Frontend: checklist and kennel-move-request creation
- Frontend: shift report sections for signs to post, kennel moves, kennel prep and confirm pickup
- Frontend: `planned` selectable in the Kennel form
- Frontend: announcement feed (24h/unresolved default, plus "view all")

## Phase 6 — Reporting & lookup
Goal: past data is easy to find without reading an inbox.
Status: Done

- Backend: search/filter shift reports by cat, date, kennel
- Backend: per-cat history endpoint (fecal/pee/food, notes, meet-and-greets, play notes, photos)
- Backend: photo query by cat or unassigned, newest first
- Backend: Admin-only photo download, single or bulk zip, with descriptive filenames
- Backend: `ActivityLog` model, written on every Cat and Kennel create/edit/delete
- Backend: Admin-only per-cat / per-kennel activity-history endpoint
- Frontend: shift report search/browse
- Frontend: cat history/profile view
- Frontend: photo browse with filters, report links, and tag editing
- Frontend: Admin photo download controls
- Frontend: Admin activity-history view on cat/kennel detail

## Phase 7 — Email notifications
Goal: the Google Group keeps receiving what it receives today, without anyone re-typing it.
Status: Done (real SendGrid delivery verified to a personal address)

- SendGrid integration
- Templates for the seven emailed Announcement types (new arrival, pending/adopted, back available, returned to RCC, kennel needs reset, ad-hoc/manual including kennel-prep checklists, kennel move requested); dewormer due and probiotic needed stay in-app only
- Send emails from the same Announcement-creation events
- "Shift report submitted" email, sent on report creation (plain text, no photos)
- Send-failure handling and logging

## Phase 8 — PWA, mobile & desktop polish
Goal: it works like an app on a volunteer's phone, and is equally usable in a desktop browser.
Status: Code complete. Real-device checks on iPhone (install, camera/HEIC upload) still to do; Android install unverified (no test device).

- Service worker and manifest via `vite-plugin-pwa`, with a "new version — Reload" prompt instead of silent auto-update (done)
- Manifest/apple-touch icons and favicon generated from the org's site icon on lostdogrescue.org (done; swap in an official file by replacing `frontend/public/logo.png` and running `bun run generate-pwa-assets`)
- "Add to home screen" verified on iOS and Android
- Mobile-first responsive pass across all screens: hamburger nav, phone cards in place of wide tables, 16px inputs (no iOS focus zoom), safe-area padding, offline banner (done; checked at 390px and desktop widths in Chrome)
- Photos converted to JPEG (max 2560px) on the device before upload, so HEIC displays everywhere; the Admin "original" download is that JPEG (done)
- Real-device test of photo capture/upload

## Phase 9 — Deployment & hardening
Goal: it runs in production, reliably, with backups.
Status: In progress — deployed on Railway at `https://biscuitslove.com` (since Dec 13, 2026; before that `https://7cornerscats.com` from Nov 22, 2026, at `app.7cornerscats.com`; moved to the bare domain Nov 28, 2026, with DNS now on Cloudflare and `app.` 301-redirecting): single-image `Dockerfile` that migrates on startup, Railway Postgres, production R2 bucket, super admin created via `create-super-admin`; see `docs/deployment.md`. Scheduled Postgres backups enabled. Production smoke test passed. Remaining: restore drill, switching 7 Corners' recipients to the Google Group at launch. Off-site photo backups deferred (Nov 22, 2026).

- Production Dockerfile: one image in which Express serves the built frontend same-origin with `/api` (chosen over separate frontend/backend images so session cookies are first-party on Railway's `*.up.railway.app` domains, which are cross-site to each other)
- Provision managed Postgres, S3-compatible bucket, and container host — Railway (per `Tech-Stack.md`; steps in `docs/deployment.md`)
- Photo storage for production: S3-compatible `S3Storage` selected by `S3_*` env vars; thumbnails generated at upload (`bun run backfill-thumbnails` for older photos); presigned thumbnail URLs; storage deletes go through the `PendingStorageDelete` outbox; `bun run storage:reconcile` reports/deletes orphaned objects (code done; not yet run against a real R2 bucket)
- Production secrets/env vars
- Deploy pipeline — Railway auto-deploys `main`; the container runs `prisma migrate deploy` before starting (Railway deprecated `railway.json`, so no pre-deploy hook), `/api/health` gates the switch-over
- Basic logging and error monitoring
- Verified database backups — scheduled Railway volume backups enabled; restore drill (`pg_dump` → local scratch DB) pending; see `docs/deployment.md#database-backups`
- Smoke test of full user flows against production — done Nov 22, 2026

### Next steps (to finish Phase 9)

Tick these off here as they're done, and record details in the Railway setup log in `docs/external-services.md`.

- [ ] **Restore drill:** `pg_dump` production → restore into a local scratch database → confirm the real accounts are there (commands in `docs/deployment.md#database-backups`)
- [x] **Production smoke test** on `https://app.7cornerscats.com` (done Nov 22, 2026; no new errors in either Sentry project):
  - add a volunteer
  - submit a shift report with a photo; the original and `.thumb.jpg` appear in the `lostdog-photos` R2 bucket, and the thumbnail shows in the app
  - the notification email reaches the personal `NOTIFICATION_TO` address with `app.7cornerscats.com` links
  - no new errors in Sentry (`lostdog-server`, `lostdog-frontend`)
- [ ] **Run `bun run storage:reconcile` against the production bucket** (inside the container via `railway ssh`) to confirm it reports 0 orphans
- [ ] **Record in the setup log:** the Railway plan and region, and which Postgres backup schedules are on (daily/weekly/monthly)
- [x] **Move to the bare domain** `https://7cornerscats.com` (done Nov 28, 2026): DNS moved from GoDaddy to Cloudflare, `app.` 301-redirects, `BETTER_AUTH_URL`/`FRONTEND_URL` updated. Checked the same day:
  - Email links use `FRONTEND_URL`, which is `https://7cornerscats.com` in Railway and loaded by the running deployment. Not yet seen in a real email.
  - Sentry Allowed Domains is `*` on both projects, so no change was needed.
  - No Sentry issues in the 24h after the switch.
  - Superseded by the move to `biscuitslove.com` below.
- [x] **Move to `biscuitslove.com`** (done Dec 13, 2026): `biscuitslove.com` (registered at Cloudflare) and `staging.biscuitslove.com` added in Railway, `BETTER_AUTH_URL`/`FRONTEND_URL` switched, and email sent as `noreply@biscuitslove.com` (verified in Resend via autoconfigure). Checked: health OK and a made-up sign-in returns `401` on both. The old `7cornerscats.com` addresses were deliberately left without forwarding. Both app records switched to DNS only and a `_dmarc` record added the same day.
- [ ] **At launch** (alongside Phase 10's pilot/cutover): set 7 Corners' email recipients (Email settings) to the Google Group, then have volunteers install the app from `biscuitslove.com` (instructions: `docs/install-app.md`)

Nice to have, not blocking launch:

- [ ] **Off-site photo backups — deferred (decided Nov 22, 2026).** R2 has no versioning, so a deleted or overwritten photo can't be recovered; revisit with a scheduled copy (e.g. `rclone sync`) of `lostdog-photos` to a second bucket or provider
- [ ] Upgrade Bun to 1.4.6+ (local and `BUN_VERSION` in the `Dockerfile`) and add `--preload @sentry/bun/import` to the `start` script and the `Dockerfile` `CMD`, so Sentry records Express/Prisma spans and the "diagnostics-channel" startup warning goes away
- [ ] Slim the production image: the release stage installs frontend runtime deps too (~660 MB of `node_modules`) that the server never uses
- [x] Redirect `www.7cornerscats.com` → `https://7cornerscats.com` (done Nov 28, 2026; a proxied `www` CNAME plus the Cloudflare redirect rule `www to apex`, 301; see `docs/external-services.md#the-apps-address`)

## Addition — In-app feedback
Goal: let volunteers report bugs and suggest improvements without leaving the app, ahead of the Phase 10 pilot.
Status: Done (Dec 1, 2026)

- `Feedback` (Bug/Enhancement; New → Under review → Planned → Done / Won't do; admin-set priority; admin-only internal notes; auto-captured page and, for bugs, user agent), `FeedbackComment` thread, `FeedbackAttachment` screenshots (max 3, under `feedback/<id>/`, deleted via the storage outbox and covered by `storage:reconcile`)
- A Volunteer sees only their own items (others' return 404); Admins see all and triage. The submitter can edit/delete/change screenshots only while New; both sides can reply at any status. No email notifications
- `/feedback` list with server-side paging and filters (type, status incl. "open", text search, date range; priority and submitter for Admins), `/feedback/new`, `/feedback/:id`, `/feedback/:id/edit`; reached from the account menu (desktop) and the More sheet (phones)
- Image-upload plumbing shared with photos now lives in `backend/src/lib/imageUpload.ts`

## Addition — Organizations & locations (multi-location)
Goal: serve several rescue organizations, each running one or more PetSmart locations, from one deployment, with every location's data visible only to its members. Done before launch while only test data exists.
Status: In progress (Dec 2026), as a stack of PRs:

- [x] **PR 1 — Renames.** `Group` → `KennelMates` throughout the code, schema and API (`/api/kennel-mates`); root workspace package `biscuits`
- [x] **PR 2 — Data model and scoping.**
  - Schema: `Organization`, `Location`, `OrganizationMembership` (org admin), `LocationMembership` (per-location role, categories, removal), and `User.isSuperAdmin`, replacing `User.role`/`categories`. `locationId` on every root table; kennel numbers and email settings are unique per location.
  - Access: every location-scoped router mounts `requireLocation` (`X-Location-Id` header, effective role in `lib/locationAccess.ts`), and every query filters by the active location (checked by `src/test/locationIsolation.test.ts`).
  - Email: the outbox sends to each location's `notificationEmails` under its own switches and time zone. One open draft per user per location.
  - People: the Users page manages this location's memberships, and adding an existing account adds a membership and emails them. Feedback: the super admin triages, location admins read their location's.
  - Frontend: `LocationProvider`/`useIsLocationAdmin`, with the location picked automatically (link, last used, first).
  - Scripts: `create-super-admin`, `seed-kennels --location`, `backfill-location-settings`.
- [x] **PR 3 — Location switcher** under "Biscuits" in the banner (a menu grouped by organization when there is more than one; switching goes Home), a choose-location page for someone with several and no choice on this device, and per-location reminder rotation
- [x] **PR 4 — Admin consoles:** Platform setup for the super admin (`/admin/organizations`: organizations, their locations with time zone, recipients and starting kennels, organization admins; archive/restore), an organization overview for org admins (`/organization`), and "Where emails go" (recipients and time zone) on a location's Email settings. Location-only Admins are still made on each location's Users page
- [x] **PR 5 — Cat transfer** between locations of one organization: "Move to another location" on an Available cat for Admins of both locations (`PATCH /api/cats/:id/transfer`, `transferCat` in `catStatus.ts`, `CatTransfer` rows), emailed TransferredOut (with a remove-sign task if a sign is up) and informational TransferredIn cards, history labelled "at <location>" and the moved cat's old photos still viewable
- [ ] **PR 6 — Partner rescue name** per organization (`ReturnedToPartner` → `ReturnedToPartner`) and org branding
- [ ] **PR 7 — Docs** (project scope with sign-off) and the neutral production domain once one is bought

## Phase 10 — QA & launch
Goal: confident handoff to real volunteers.
Status: Not started

- End-to-end pass through every flow in `project-scope.md`
- Admin walkthrough/training
- Volunteer quick-start guide
- Pilot with a few volunteers alongside the email process
- Collect feedback and fix issues
- Full cutover from email to the app
