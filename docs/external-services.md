# External Services & Tools

Setup, configuration, and troubleshooting for the third-party services this app depends on: the `7cornerscats.com` domain (registered at GoDaddy, DNS on Cloudflare), Cloudflare R2 (photo storage), Resend (email), Sentry (error monitoring), Railway (production hosting), ngrok (testing from a phone), and Better Auth (sign-in and sessions). R2, Resend, Sentry, and ngrok are optional in local development. With their settings blank, the app falls back to local disk, logs emails to the console, reports errors only to the log, and runs only on `localhost`. Tools installed on your own Mac (VS Code, Claude Code, DataGrip) are in [`dev-machine-setup.md`](dev-machine-setup.md). For everyday commands, see [`cheat-sheet.md`](cheat-sheet.md). For the full list of env vars, see [`post-pull-checklist.md`](post-pull-checklist.md).

| Service | Used for | Needed in dev? | Settings (`backend/.env` unless noted) |
|---|---|---|---|
| [Domain & DNS](#domain--dns-7cornerscatscom) | `7cornerscats.com`: email sender and the app's address | No — only for real email and production | DNS records in Cloudflare (no `.env` settings) |
| [Cloudflare R2](#cloudflare-r2-photo-storage) | Photo storage | No — local disk by default | `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_REGION` (optional) |
| [Resend](#resend-email-notifications) | Notification emails | No — printed to the log by default | `RESEND_API_KEY`, `EMAIL_FROM`, `NOTIFICATION_TO` |
| [Sentry](#sentry-error-monitoring) | Errors, traces, logs, and Session Replay from the backend and the browser | No — off when the DSNs are blank | `SENTRY_DSN`, `SENTRY_ENVIRONMENT`, `SENTRY_RELEASE`; `PUBLIC_SENTRY_DSN`, `PUBLIC_SENTRY_ENVIRONMENT`, `PUBLIC_SENTRY_RELEASE`, and `SENTRY_AUTH_TOKEN` (build only) in `frontend/.env` |
| [Railway](#railway-production-hosting) | Hosting the production app and its Postgres | No — production only | Set in the Railway dashboard, not in `.env` files (see [`deployment.md`](deployment.md#one-time-setup)) |
| [ngrok](#ngrok-phone--remote-testing) | Using the dev app from another device | No — only for phone testing | `TUNNEL_URL`, plus `PUBLIC_API_URL` and `TUNNEL_HOST` in `frontend/.env` |
| [Better Auth](#better-auth-sign-in--sessions) | Sign-in, sessions, roles | Yes — always on (a library, no account) | `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `FRONTEND_URL` |

## Domain & DNS (`7cornerscats.com`)

The app's domain is **`7cornerscats.com`**. It is **registered at GoDaddy**, which is where it's renewed and where the nameservers are set, but its **DNS is hosted on Cloudflare** (since Nov 28, 2026; nameservers `uma.ns.cloudflare.com` and `braden.ns.cloudflare.com`, on the same Cloudflare account as R2, Free plan). It sends the app's email through Resend and is the app's address.

- **DNS changes are made in Cloudflare:** [dash.cloudflare.com](https://dash.cloudflare.com) → `7cornerscats.com` → **DNS → Records**. GoDaddy's DNS page no longer does anything. Records edited there are silently ignored.
- **GoDaddy is only for the registration:** renewal, contact details, and the nameserver setting (**My Products → Domains → `7cornerscats.com` → Nameservers**). Don't switch the nameservers back to GoDaddy's: its DNS doesn't have the current records.
- DNS moved off GoDaddy because GoDaddy can't point the bare domain at Railway. See [The app's address](#the-apps-address).

> **Other developers:** the GoDaddy and Cloudflare accounts are Sandy's. Ask before changing any record, since a wrong DNS edit can stop email for everyone.

### Current records

| Type | Name | Content | Proxy | What it's for |
|---|---|---|---|---|
| TXT | `resend._domainkey` | `p=…` (copy from Resend → Domains) | n/a | Resend DKIM key. **To add** during the Resend switch (Dec 2026). |
| MX | `send` | `feedback-smtp.<region>.amazonses.com` (from Resend), priority 10 | n/a | Resend bounce handling (return path). **To add.** Only affects `send.7cornerscats.com`, not mail *to* `@7cornerscats.com`. |
| TXT | `send` | `v=spf1 include:amazonses.com ~all` (from Resend) | n/a | Resend SPF, on the return-path subdomain. **To add.** |
| CNAME | `em1210` | `u117331245.wl246.sendgrid.net` | DNS only | Old SendGrid return path / SPF. Delete once Resend is live. |
| CNAME | `s1._domainkey` | `s1.domainkey.u117331245.wl246.sendgrid.net` | DNS only | Old SendGrid DKIM key 1. Delete once Resend is live. |
| CNAME | `s2._domainkey` | `s2.domainkey.u117331245.wl246.sendgrid.net` | DNS only | Old SendGrid DKIM key 2. Delete once Resend is live. |
| TXT | `_dmarc` | `v=DMARC1; p=quarantine; adkim=r; aspf=r; rua=mailto:dmarc_rua@onsecureserver.net;` | n/a | DMARC policy |
| TXT | `_twilio` | `twilio-domain-verification=e0d501c59c2f43719d67e68a664aca38` | n/a | Verified the domain with the old Twilio/SendGrid account. Delete once Resend is live. |
| CNAME | `@` (shown as `7cornerscats.com`) | `5oa2itd0.up.railway.app` | **DNS only** | The app on Railway. Cloudflare flattens it to Railway's IP. |
| TXT | `_railway-verify` | `railway-verify=e0ea7858…` | n/a | Proves to Railway that we own `7cornerscats.com`. Keep it. |
| CNAME | `app` | `lostdog-production.up.railway.app` | **Proxied** | Exists only so the redirect rule can send `app.` to the bare domain. The target is never reached. |
| CNAME | `www` | `7cornerscats.com` | **Proxied** | Exists only so the redirect rule can send `www.` to the bare domain. The target is never reached. |
| CNAME | `staging` | `dt3qjh2x.up.railway.app` | **DNS only** | The staging copy on Railway (see [`deployment.md`](deployment.md#staging-environment-internet-reachable-test-copy)). Its own target, not `lostdog-staging.up.railway.app`. |
| TXT | `_railway-verify.staging` (as Railway showed it) | `railway-verify=…` | n/a | Proves to Railway that we own `staging.7cornerscats.com`. Keep it. |

**Proxy status rule:** every record that points at another service (Railway, and the old SendGrid CNAMEs) must be **DNS only (grey cloud)**. A proxied (orange) CNAME breaks DKIM checks, and on `@` it puts Cloudflare's wildcard certificate in front of Railway's. The only proxied records are `app` and `www` (`staging` is DNS only, like `@`), which exist just so Cloudflare can redirect them (see [The app's address](#the-apps-address)).

### Allowing Resend to send as `@7cornerscats.com`

A mail server only accepts email "from" a domain if that domain's DNS says the sender is allowed. Otherwise the email lands in spam or is rejected. Resend gets that permission through **Domains** (Resend → Domains → Add Domain → `7cornerscats.com`):

- **Easiest:** click **Sign in to Cloudflare** on the domain's page in Resend. It adds the records to Cloudflare itself (Domain Connect). Otherwise choose manual setup and add them by hand in Cloudflare.
- **The records** (exact values are on the domain's page in Resend):
  - `resend._domainkey` (`TXT`): the DKIM signing key. Resend signs each email as `7cornerscats.com`, and receiving servers check the signature against it.
  - `send` (`MX` and `TXT`): the return path. Bounces go to `send.7cornerscats.com`, and its SPF record passes SPF for it. It doesn't touch mail sent *to* `@7cornerscats.com`, so it doesn't conflict with [receiving email](#receiving-email-at-7cornerscatscom-mx-records) at the root.
  - In Cloudflare's **Name** field, enter `resend._domainkey` / `send`, not the full name with `.7cornerscats.com`.
- **Click Verify in Resend** after any change. Cloudflare changes usually show up within minutes.
- **Don't delete or edit these records.** Without them, email stops arriving in inboxes. If DNS ever moves again, copy them across by hand: Cloudflare's import scan only tries common names and may miss them.
- **Switching from SendGrid (Dec 2026):** the Resend and SendGrid records don't overlap, so both can exist during the switch. After a production email arrives through Resend with DKIM passing, delete `em1210`, `s1._domainkey`, `s2._domainkey` and `_twilio`, remove `SENDGRID_API_KEY` from Railway, and close the SendGrid account.

### What else is in DNS

- **DMARC** (`TXT` at `_dmarc`): `v=DMARC1; p=quarantine; adkim=r; aspf=r; rua=mailto:dmarc_rua@onsecureserver.net;`
  - This is GoDaddy's default, carried over to Cloudflare. It tells receivers to send email that fails authentication to spam.
  - Resend's DKIM signature matches the domain, so the app's emails pass.
  - Reports go to a GoDaddy address; change `rua` to your own address to see them.
- **Twilio verification** (`TXT` at `_twilio`): Twilio owns SendGrid, and this record tied the domain to the old SendGrid account. Delete it once Resend is live.
- **No SPF record** at the root (`TXT v=spf1 …`). That's fine for Resend, since its SPF check runs on the `send` return-path subdomain. If anything else ever sends as `@7cornerscats.com` (e.g. Google Workspace or GoDaddy email), add a **single** SPF record covering all senders. Two SPF records break SPF.
- **No MX records** (as of Nov 2026): the domain can't **receive** email. Replies to `team@7cornerscats.com` bounce. See [Receiving email](#receiving-email-at-7cornerscatscom-mx-records) below to fix that.

### Receiving email at `@7cornerscats.com` (MX records)

**MX** ("mail exchanger") records tell the rest of the internet which server accepts email *for* a domain. They only affect **receiving**: Resend keeps sending the app's notifications whether or not MX records exist. Without them, anyone who replies to a notification, or emails `team@7cornerscats.com`, gets a bounce.

You don't pick MX values yourself. They come from whichever service will receive the mail, so the first step is choosing one:

| Option | Cost | Best if… | MX records to add (Name `@`) |
|---|---|---|---|
| **[ImprovMX](https://improvmx.com)** forwarding (recommended to start) | Free tier | You just want `team@7cornerscats.com` to land in an existing inbox (a personal Gmail, or the org's Google Group) | `mx1.improvmx.com` priority **10**, `mx2.improvmx.com` priority **20** |
| **Google Workspace** | Paid; free for eligible nonprofits via [Google for Nonprofits](https://www.google.com/nonprofits/) | The org wants real `@7cornerscats.com` mailboxes with Gmail | `smtp.google.com` priority **1** (one record) |
| **GoDaddy email** (Microsoft 365 from GoDaddy) | Paid | You'd rather buy from GoDaddy | GoDaddy shows them, but since DNS is on Cloudflare you must add them in Cloudflare yourself |

Always copy the exact values from the provider's own setup page at the time you do it; the ones above are current as of Nov 2026.

#### Adding the records in Cloudflare (step by step)

1. Sign up with the chosen provider and add `7cornerscats.com` as a domain there. For ImprovMX, enter the domain, set the inbox to forward to, then create the alias `team` → that inbox. The provider's dashboard then shows the records it expects. If it offers to add them automatically and asks for your DNS host, pick Cloudflare, or add them by hand as below.
2. Sign in at [dash.cloudflare.com](https://dash.cloudflare.com) → `7cornerscats.com` → **DNS → Records**.
3. Look through the record list for existing `MX` rows. As of Nov 2026 there are none. If any exist, delete them unless you know they're in use, because records from two providers would split your mail.
4. Click **Add record** and fill it in:
   - **Type:** `MX`
   - **Name:** `@`, meaning the domain itself. Don't type `7cornerscats.com`.
   - **Mail server:** the server from the table, e.g. `mx1.improvmx.com`
   - **Priority:** the number from the table. When there are several records, the lower number is tried first.
   - **TTL:** Auto
5. Click **Save**, then repeat step 4 for each additional MX record (e.g. `mx2.improvmx.com` at priority 20).
6. Add the provider's **SPF** record if it asks for one, e.g. ImprovMX's `TXT` with Name `@` and Value `v=spf1 include:spf.improvmx.com ~all`. There must be only **one** `v=spf1` TXT record at `@`. If a second provider later needs SPF too, merge both into one record (`v=spf1 include:a include:b ~all`) rather than adding another. This doesn't affect Resend, which passes SPF through its own `send` record.
7. **Don't touch** the Resend records (`resend._domainkey`, and the `MX`/`TXT` at `send`) or `_dmarc` while you're in there. The `MX` at `send` is Resend's; the new ones go at `@`.
8. Wait: usually minutes, up to 48 hours. Then click **Verify** (or the equivalent) in the provider's dashboard.

#### Checking it works

- `dig +short MX 7cornerscats.com` — should list exactly the new servers, e.g. `10 mx1.improvmx.com.` and `20 mx2.improvmx.com.`
- From a *different* address (not the inbox it forwards to), send a test email to `team@7cornerscats.com` and confirm it arrives. Gmail sometimes hides a message you sent to yourself.
- Reply to an app notification email and check where the reply lands
- **It bounces with "domain not found" or "no MX":** DNS hasn't updated yet, or the record was saved as the wrong type (an `A` or `TXT` instead of `MX`).
- **It arrives in spam:** check the forwarding provider's SPF record from step 6 is in place.

### The app's address

**The app lives at `https://7cornerscats.com`** (since Nov 28, 2026). The old `https://app.7cornerscats.com` and `https://www.7cornerscats.com` both 301-redirect there, keeping the path and query string. Before that date the app ran on `app.`, and the steps below are how it moved.

**Why DNS had to move:** Railway connects a custom domain with a `CNAME` record and has no fixed IP, so `A` records won't work. DNS doesn't allow a `CNAME` on the bare domain unless the DNS host supports "CNAME flattening" or `ALIAS` records. GoDaddy doesn't, and Railway's docs list it as unsupported. Cloudflare flattens a `CNAME` on `@` automatically. That's why the app first lived on `app.` and why DNS moved to Cloudflare.

**No code changes are involved.** The app's address comes only from `BETTER_AUTH_URL` and `FRONTEND_URL`:
- sign-in `trustedOrigins` in `auth.ts`
- CORS in `index.ts`
- email links in `emailTemplates.ts`
- the CSP's HTTPS check in `frontendHosting.ts`

`PUBLIC_API_URL` stays blank, since the backend serves the frontend from the same origin.

All four steps were done on Nov 28, 2026. See the log below.

1. **Move DNS to Cloudflare.** Copy every record across first, then change the nameservers at GoDaddy.
2. **Add the bare domain in Railway.** Go to the app service → **Settings → Networking → + Custom Domain**, enter `7cornerscats.com`, and use port `8080` (the `PORT` Railway gives the container). Railway shows **two** records. Add both in Cloudflare under **DNS → Records → Add record**:
   - **CNAME**, Name `@`, Target `<something>.up.railway.app`, **DNS only**. Cloudflare notes that it will flatten it, which is expected. Railway gives the bare domain its **own** target (`5oa2itd0.up.railway.app`), not the service's `lostdog-production` one. To see the records again, click the domain's status in Railway's Networking settings.
   - **TXT**, with the Name and Content exactly as Railway shows them (leave `.7cornerscats.com` off the Name). Both are required: without the `TXT`, the domain returns `404` even once the `CNAME` works.
   - Check that the CNAME's cloud is **grey** after saving. Cloudflare can default a new `@` CNAME to Proxied. That still loads the site, but Cloudflare serves its wildcard certificate instead of Railway's. You can tell from `dig +short @1.1.1.1 A 7cornerscats.com`: `104.21.x`/`172.67.x` means proxied, Railway's `153.52.x` means DNS only.
   - Wait for Railway's green check. Railway then issues the HTTPS certificate on its own.
3. **Switch the app's URL settings**, only after step 2's green check. Set `BETTER_AUTH_URL` and `FRONTEND_URL` to `https://7cornerscats.com`, written out literally (see step 7 in [`deployment.md`](deployment.md#one-time-setup)). Saving redeploys. After that, sign-in only works on the bare domain. On Nov 28 this was saved before the `@` CNAME existed, so sign-in briefly worked nowhere. Sessions and installed PWAs are tied to the hostname, so everyone signs in again and reinstalls from the new address. Links in notification emails use `FRONTEND_URL`.
4. **Redirect `app.` to the bare domain:**
   - In Cloudflare, switch the `app` record to **Proxied (orange)**. Redirect rules only run on proxied traffic.
   - Go to **Rules → Overview → Create rule → Redirect Rule**. The live rule is called `app subdomain to apex`:
     - **Wildcard pattern**, Request URL `https://app.7cornerscats.com/*`. Cloudflare rejects `http*://` with "Please include the protocol in the Request URL". Plain `http://` is covered anyway, since "Always Use HTTPS" sends it to `https://app.…` first.
     - **Target URL** `https://7cornerscats.com/${1}` (`${1}` is the path captured by the `*`)
     - **Preserve query string** on
     - **Status code:** `302` while testing, then `301`. Browsers cache a 301 for a long time.
   - When you click Deploy, Cloudflare may warn "Your DNS configuration may not be proxying traffic for http…". Choose **Deploy anyway**. Closing the dialog discards the rule.
   - New rules and edits took **about 2 minutes** to take effect everywhere. Before that, `app.` returned Railway's `404 Application not found` (`x-railway-fallback: true`), not a redirect.
   - Remove `app.7cornerscats.com` from Railway's Networking settings, and delete the `_railway-verify.app` TXT record.
   - **`www` redirect (done Nov 28, 2026):** works the same way.
     - A **proxied** CNAME `www` → `7cornerscats.com`.
     - A second redirect rule, `www to apex`: Wildcard pattern `https://www.7cornerscats.com/*` → `https://7cornerscats.com/${1}`, 301, query string preserved.
     - There's no Railway step, because `www` traffic never reaches Railway. Cloudflare's free certificate already covers `*.7cornerscats.com`, so HTTPS works on `www` once the record is proxied.

R2 doesn't need a domain: photo links are signed `*.r2.cloudflarestorage.com` URLs.

### Moving to `biscuitslove.com` (planned)

Bought Dec 13, 2026 as a name for the whole platform, now that Biscuits serves several rescues; `7cornerscats.com` belongs to one PetSmart. **None of these steps has been done yet.** As with the move to the bare domain above, there are no code changes: the address comes only from `BETTER_AUTH_URL`/`FRONTEND_URL`, and the sender from `EMAIL_FROM`. Do staging first, then production, and tick each step off here with the date.

**What people notice:** everyone signs in again, and installed apps have to be removed and installed again from the new address, because sessions and installed PWAs are tied to the hostname. Old links, bookmarks and links in emails already sent keep working through the redirects in step 6. Do the production switch before volunteers install the app at launch, so nobody has to reinstall.

1. **Put the domain on Cloudflare** (same account as `7cornerscats.com` and R2). Go to **Onboard a domain**, enter `biscuitslove.com`, and pick the Free plan. Then, at the registrar where it was bought, replace its nameservers with the two Cloudflare shows. If it was bought through Cloudflare Registrar, this is already done. Wait for Cloudflare to say the domain is **Active**. Check with `dig +short @1.1.1.1 NS biscuitslove.com`.
2. **Let Resend send as `@biscuitslove.com`.** In Resend → **Domains → Add Domain**, add `biscuitslove.com` and the records it lists (`resend._domainkey` TXT, `send` MX and TXT) in Cloudflare, all **DNS only**, the same way as [for the old domain](#allowing-resend-to-send-as-7cornerscatscom). Add a DMARC record too: TXT `_dmarc`, `v=DMARC1; p=none;` to start (tighten to `p=quarantine` once a few weeks of mail pass). Click **Verify** and wait for green. Keep `7cornerscats.com` verified in Resend until step 5 is done.
3. **Staging on `staging.biscuitslove.com`:**
   - In Railway, switch to the `staging` environment → app service → **Settings → Networking → + Custom Domain** → `staging.biscuitslove.com`, port `8080`. Add the CNAME (**DNS only**) and the `_railway-verify.staging` TXT it shows in Cloudflare, and wait for the green check.
   - Then set, in the staging environment: `BETTER_AUTH_URL` and `FRONTEND_URL` to `https://staging.biscuitslove.com`, and `EMAIL_FROM="Biscuits (TEST) <noreply@biscuitslove.com>"`.
   - Check: sign in, submit a shift report, and confirm its email comes from `noreply@biscuitslove.com`, its links open `staging.biscuitslove.com`, and Gmail's **Show original** says SPF, DKIM and DMARC `PASS`.
   - Remove `staging.7cornerscats.com` from the staging service's Networking settings and redirect it (step 6).
4. **Production on `biscuitslove.com`:** in the production environment, **+ Custom Domain** → `biscuitslove.com`, port `8080`. In Cloudflare add the `@` CNAME (**DNS only**; Cloudflare flattens it) and the `_railway-verify` TXT exactly as Railway shows them. Wait for the green check. `curl -s https://biscuitslove.com/api/health` should print `{"status":"ok","database":"connected"}`. Sign-in doesn't work there yet; that's expected until step 5.
5. **Switch production's settings**, only after step 4's green check: `BETTER_AUTH_URL` and `FRONTEND_URL` to `https://biscuitslove.com` (written out literally), and `EMAIL_FROM="Biscuits <noreply@biscuitslove.com>"`. Saving redeploys; from then on sign-in only works on `biscuitslove.com`. Repeat step 3's email check on production.
6. **Redirect the old addresses**, all 301 with the query string kept, through Cloudflare redirect rules as [above](#the-apps-address):
   - In the `biscuitslove.com` zone: a **proxied** CNAME `www` → `biscuitslove.com` and a rule `https://www.biscuitslove.com/*` → `https://biscuitslove.com/${1}`.
   - In the `7cornerscats.com` zone: remove `7cornerscats.com` from Railway's Networking settings, switch the `@` CNAME to **Proxied**, and add a rule `https://7cornerscats.com/*` → `https://biscuitslove.com/${1}`. Change the existing `app subdomain to apex` and `www to apex` rules to target `https://biscuitslove.com/${1}` directly, so nobody goes through two redirects. Switch the `staging` CNAME to **Proxied** and add `https://staging.7cornerscats.com/*` → `https://staging.biscuitslove.com/${1}`.
   - Check: `curl -sI https://7cornerscats.com/cats/1?x=1` (and `app.`, `www.`, `staging.`) returns `301` with `location: https://biscuitslove.com/cats/1?x=1` (`staging.biscuitslove.com/…` for staging).
7. **Tidy up:**
   - Update the docs that name the address: [`install-app.md`](install-app.md), this file's [The app's address](#the-apps-address) and DNS tables, and `deployment.md`. Any doc still saying `7cornerscats.com` is about the old address.
   - Keep `7cornerscats.com` registered and renewing at GoDaddy for at least a year, so the redirects keep old links and bookmarks working.
   - Once no email has been sent from `@7cornerscats.com` for a few weeks, remove it from Resend and delete its `resend._domainkey`/`send` records.
   - Receiving email at `@biscuitslove.com` (e.g. `team@`) is optional and works as in [Receiving email](#receiving-email-at-7cornerscatscom-mx-records).

### Checking & troubleshooting

- `dig +short TXT resend._domainkey.7cornerscats.com` — should print the `p=…` DKIM key; `dig +short MX send.7cornerscats.com` should print an `amazonses.com` server
- `dig +short NS 7cornerscats.com` — should print `uma.ns.cloudflare.com` and `braden.ns.cloudflare.com`. If it prints `domaincontrol.com`, the nameservers were switched back to GoDaddy.
- `dig +short TXT _dmarc.7cornerscats.com` / `dig +short MX 7cornerscats.com`
- `dig +short @1.1.1.1 A 7cornerscats.com` — should print Railway's IP (`153.52.x`), not Cloudflare's (`104.21.x`/`172.67.x`). `curl -s https://7cornerscats.com/api/health` should print `{"status":"ok","database":"connected"}`.
- `curl -sI https://app.7cornerscats.com/cats/1` and `curl -sI https://www.7cornerscats.com/cats/1` — both should return `301` with `location: https://7cornerscats.com/cats/1`.
- Some `dig` installs return nothing from the default resolver. Add `@1.1.1.1` (e.g. `dig +short @1.1.1.1 NS 7cornerscats.com`). In a shell loop, don't quote `"$type $name"` as one argument, or `dig` silently returns nothing.
- Cloudflare adds the domain to the **Name** field for you, just as GoDaddy did. Enter `resend._domainkey`, not `resend._domainkey.7cornerscats.com`, or the record ends up at `resend._domainkey.7cornerscats.com.7cornerscats.com` and Resend's Verify fails.
- A record that suddenly stops working may have been switched to **Proxied**. Records pointing at Railway must stay **DNS only**.
- To see whether an email passed: in Gmail, open it → ⋮ → **Show original**. `SPF`, `DKIM`, and `DMARC` should all say `PASS`.

### How DNS moved to Cloudflare (Sandy, Nov 28, 2026)

1. Checked first: DNSSEC was off at GoDaddy (no `DS` record), so the nameservers could change without first turning it off. Recorded the live records with `dig` for comparison.
2. In Cloudflare (the R2 account), went to **Onboard a domain**, entered `7cornerscats.com`, picked the Free plan and a quick scan. The scan missed `em1210`, `_twilio` and `_railway-verify.app`, which were added by hand from GoDaddy's record list.
3. Deleted the leftovers it imported or that GoDaddy had added:
   - the two `@` `A` records (`76.223.105.230`, `13.248.243.5`, GoDaddy's parking page)
   - `www` (a CNAME to the parking page)
   - `_domainconnect` (GoDaddy's hook that lets other services edit its DNS)
   - GoDaddy's `NS` records, since Cloudflare manages its own
4. Set every CNAME to **DNS only**. That left the 7 records in [Current records](#current-records).
5. In GoDaddy, went to **Nameservers → Change → I'll use my own** and entered `uma.ns.cloudflare.com` and `braden.ns.cloudflare.com`. The switch was visible on public resolvers within about 5 minutes.
6. Verified from Cloudflare's DNS: every SendGrid, DMARC, Twilio and Railway record resolved with the same values as before, and `https://app.7cornerscats.com/api/health` returned OK.
7. Moved the app to the bare domain, following steps 2–4 in [The app's address](#the-apps-address):
   - Added `7cornerscats.com` in Railway (target `5oa2itd0.up.railway.app`) and its `@` CNAME and `_railway-verify` TXT in Cloudflare.
   - The CNAME first saved as Proxied. Switching it to DNS only gave Railway's own Let's Encrypt certificate for `7cornerscats.com`.
   - Set `BETTER_AUTH_URL`/`FRONTEND_URL` to `https://7cornerscats.com`.
   - Proxied `app` and added the `app subdomain to apex` redirect rule (302, then 301).
   - Removed `app.` from Railway and deleted `_railway-verify.app`.
   - Checks: health OK, a sign-in probe from the new origin returns `401` (not `403`), `app.…/cats/1?x=1` returns 301 → `7cornerscats.com/cats/1?x=1`, and the email records are unchanged.
8. Follow-up checks after the move:
   - **Email links:** every link in a notification email is `FRONTEND_URL` plus a path, read at send time (`appLink` in `emailTemplates.ts`). `railway variables --kv | grep -E '^(FRONTEND_URL|BETTER_AUTH_URL)='` showed both set to `https://7cornerscats.com`. The running deployment has loaded them: sign-in's trusted origin comes from the same variable and accepts the new origin. Emails sent before the move have `app.` links, which still work through the 301.
   - **Sentry:** both projects' **Allowed Domains** are `*`, so browser events from the new domain are accepted with no change. Checked with `sentry api /projects/foglight-innovations/<project>/` (the `allowedDomains` field). `sentry issue list … --period 24h` showed no issues in either project after the switch.
9. Added the `www` redirect: a proxied `www` CNAME → `7cornerscats.com` and the redirect rule `www to apex` (302 while testing, then 301). `https://www.7cornerscats.com/cats/1?x=1` returns 301 → `https://7cornerscats.com/cats/1?x=1`, and `http://www…` reaches the same place through "Always Use HTTPS".

## Cloudflare R2 (photo storage)

Stores uploaded photos and their thumbnails in a bucket. R2 is S3-compatible, and the app talks to it with the standard AWS S3 SDK, so any S3-compatible store works with the same settings. It was chosen over AWS S3 because downloads are free (see [`tech-stack.md`](tech-stack.md)). With the `S3_*` settings blank, photos are saved to `UPLOADS_DIR` (default `backend/uploads`), which is fine for most dev work. Nothing touches a bucket under `bun test`.

> **Other developers:** the Cloudflare account and `lostdog-photos-dev` bucket below are Sandy's personal setup, and the token can't be shared. Either leave the `S3_*` settings blank (local disk) or create your own free Cloudflare account, dev bucket, and token (steps below). Never point dev at the production bucket. Uploading or deleting reports in dev would change real photos.

### How it works

- Each upload stores the original (the JPEG made on the device, max 2560px) plus a ~480px thumbnail at `<key>.thumb.jpg`, both under `shift-reports/<reportId>/`
- Photo grids load the thumbnail straight from the bucket through a signed link that expires after 15 minutes (`GET /api/photos/:id/url`). Image data doesn't pass through the backend. The bucket stays private.
- Admin downloads (single photo and zip) still go through the backend, so files keep their descriptive names
- Deleting a report queues its files for deletion (the `pending_storage_delete` table). The backend deletes them right away and retries failures every 5 minutes, up to 10 attempts.

### Setting up (one-time)

- Sign up at [dash.cloudflare.com](https://dash.cloudflare.com) (free). R2 asks for a payment method before you can use it, but the free tier (10 GB of storage plus a monthly allowance of operations, no download fees) covers this app.
- R2 → **Create bucket**:
  - `lostdog-photos` for production, `lostdog-photos-staging` for the staging environment, plus `lostdog-photos-dev` for local testing
  - Leave **Public access** off
  - No CORS policy is needed: images load as plain `<img>` tags, which don't use CORS
- R2 → **Manage API tokens** → Create API token:
  - Permission: **Object Read & Write**
  - Scope: **Apply to specific buckets only**, picking just the bucket this token is for (one token per bucket/environment)
  - The **Access Key ID** and **Secret Access Key** are shown once, so copy them straight into `backend/.env`
- Note your **Account ID**, shown on the R2 overview page. It goes in the endpoint URL.

### `backend/.env`

- `S3_ENDPOINT=https://<ACCOUNT_ID>.r2.cloudflarestorage.com`
- `S3_BUCKET=lostdog-photos-dev` — the dev bucket locally; `lostdog-photos` only in production
- `S3_ACCESS_KEY_ID=` / `S3_SECRET_ACCESS_KEY=` — from the API token
- `S3_REGION=` — leave blank (defaults to `auto`, which R2 expects)
- All four of the first settings must be set. If any is blank, the app quietly falls back to local disk.
- Restart after changing them: `bun run dev:restart` (storage is set up once at startup)

### Testing & troubleshooting

- `grep "\[storage\]" backend.log` — shows `using S3-compatible bucket "…"` or `using local disk at …`
- Upload a photo, then check the R2 dashboard for the bucket: you should see two objects under `shift-reports/<id>/`, the original and its `.thumb.jpg`
- In the browser's network panel, grid images should load from `<ACCOUNT_ID>.r2.cloudflarestorage.com`, not from `/api/photos/…/file`
- Photos from local disk don't move to R2 automatically. Switching storage leaves older photos showing as broken images; copy them with `rclone` or start from a fresh database.
- From `backend/`:
  - `bun run backfill-thumbnails` — makes thumbnails for photos uploaded before thumbnails existed. Safe to re-run; photos it can't decode keep showing the original.
  - `bun run storage:reconcile` — lists files in the bucket that no photo points to (skipping anything less than 24h old). Add `--apply` to delete them.
- `403 SignatureDoesNotMatch` / `InvalidAccessKeyId` — wrong key pair, or a token scoped to a different bucket
- Images go blank after a tab sits open for a long time — the signed links expired. The app re-signs once on error; a page refresh fixes anything left over.
- R2 has no object versioning, so a deleted file is gone for good. For backups, use a scheduled `rclone sync` to a second bucket or provider (deferred for now; see the Phase 9 next steps in [`implementation-plan.md`](implementation-plan.md)).

### How it was set up on this machine (Sandy, Nov 2026)

1. Created a personal Cloudflare account and enabled R2, which meant adding a payment method. Usage stays within the free tier.
2. Created the bucket `lostdog-photos-dev`, with public access left off and no CORS policy. (Production bucket: see step 8.)
3. Created an R2 API token with **Object Read & Write**, limited to `lostdog-photos-dev`, and put the Account ID (in `S3_ENDPOINT`), Access Key ID, and Secret Access Key into `backend/.env`
4. First restart: every request would have failed with a signature error, because the `.env` line read `S3_SECRET_ACCESS_KEY==…`. The extra `=` became part of the key, making it 65 characters instead of 64. Fixed by removing it. If R2 rejects requests, check that the secret is exactly 64 hex characters.
5. `bun run dev:restart` — `backend.log` shows `[storage] using S3-compatible bucket "lostdog-photos-dev"`
6. Verified end to end:
   - Upload stores the original plus a 480px thumbnail
   - Grid images load from `*.r2.cloudflarestorage.com` through signed URLs; the same URL unsigned is denied
   - Admin single and zip downloads work
   - Deleting a report or a single photo removes its objects
   - A failed photo insert leaves no objects behind
   - `storage:reconcile` reports 0 orphans
7. Photos uploaded before the switch are still in `backend/uploads` on local disk, so they show as broken images while R2 is on. They weren't copied over; it's dev data. Clearing the four `S3_*` lines in `backend/.env` and restarting switches back to local disk.
8. Production (Nov 22, 2026): created the bucket `lostdog-photos` (public access off, no CORS) and an **Account API token** `lostdog-prod` with **Object Read & Write** limited to that bucket, TTL Forever, no IP filter (Railway's outgoing IPs aren't fixed). R2's token page is under **R2 → Overview → Account Details → API Tokens → Manage**, not **My Profile → API Tokens** (that's Cloudflare's general API, which doesn't issue S3 keys); of the values it shows, the **Token value** isn't used. The Access Key ID, Secret Access Key, and default endpoint went straight into Railway's variables. The Railway deploy log confirmed `[storage] using S3-compatible bucket "lostdog-photos"`.

## ngrok (phone & remote testing)

Exposes the local frontend (`localhost:3000`) at a public HTTPS address so you can try the app from a phone or another computer. This machine's free ngrok domain is fixed: **https://gratify-polyester-talon.ngrok-free.dev**.

> **Other developers:** that address belongs to Sandy's ngrok account. Each developer who wants a tunnel needs their own free ngrok account (steps below), which comes with its own fixed domain — use that wherever this section shows `gratify-polyester-talon.ngrok-free.dev`, including in your own `.env` files. Sharing one free account isn't practical: it has a single domain that only one person can tunnel through at a time, and shared monthly quotas. Only needed for testing from another device — everyday work on `localhost:3000` doesn't use ngrok.

### Installing (one-time)

- Install Homebrew first if you don't have it — the install command is on [brew.sh](https://brew.sh)
- `brew install ngrok` — install the ngrok CLI
- Sign up at [ngrok.com](https://ngrok.com) (free), then copy your authtoken from the dashboard and run `ngrok config add-authtoken <token>` — links the CLI to your account, which is what gives you the fixed domain above
- `ngrok version` — confirm it's installed

### One-time setup (`.env` files)

- `frontend/.env`: `PUBLIC_API_URL=` (blank) — the app then calls the API through the frontend's own address instead of `localhost:4000`
- `frontend/.env`: `TUNNEL_HOST=gratify-polyester-talon.ngrok-free.dev` — no `https://`; lets the dev server accept requests for that hostname
- `backend/.env`: `TUNNEL_URL=https://gratify-polyester-talon.ngrok-free.dev` — lets you sign in through the tunnel
- Restart after changing any of them: `bun run dev:restart`

### Starting & stopping

- `bun run dev:restart --ngrok` — restart both dev servers and start the tunnel; prints the public URL
- `bun run dev:restart` — restart the servers only; leaves a running tunnel alone
- `bun run dev:stop` — stop both servers and the tunnel
- `pkill ngrok` — stop just ngrok (`pkill -9 ngrok` if it won't quit)
- `pgrep -fl ngrok` — check whether it's running (no output = stopped)
- `tail -f ngrok.log` — ngrok's log when started by the script

### Using it

- Use **https://gratify-polyester-talon.ngrok-free.dev** wherever you'd use `http://localhost:3000` (e.g. `…/login` instead of `localhost:3000/login`)
- Health check: open **https://gratify-polyester-talon.ngrok-free.dev/api/health** — expect `{"status":"ok","database":"connected"}`
- From the terminal: `curl -H "ngrok-skip-browser-warning: 1" https://gratify-polyester-talon.ngrok-free.dev/api/health`
- It's `https://`, not `http://` — ngrok serves the tunnel over HTTPS
- `http://localhost:3000` keeps working at the same time

### Gotchas

- First visit in a browser shows an ngrok warning page — click **Visit Site** (once per browser)
- "The endpoint … is offline" (`ERR_NGROK_3200`) — ngrok isn't running; start it with `bun run dev:restart --ngrok`
- "Can't reach server" on login — usually `PUBLIC_API_URL` isn't blank, or the frontend wasn't restarted after changing it; a hard refresh (`Cmd+Shift+R`) also clears the old cached app
- Links in notification emails still point at `FRONTEND_URL` (`http://localhost:3000`), so they only open on this Mac
- `kill $(lsof -t -i :3000)` also kills ngrok — use `kill $(lsof -t -iTCP:3000 -sTCP:LISTEN)` (only the listening server) or `bun run dev:stop`

### How it was set up on this machine (Sandy, Oct 2026)

1. Installed Homebrew (7.0.11) using the install command from [brew.sh](https://brew.sh)
2. `brew install ngrok` — installs ngrok 3.39.13 to `/opt/homebrew/bin/ngrok` (Homebrew installs it as a cask)
3. Created a free account at [ngrok.com](https://ngrok.com), then `ngrok config add-authtoken <token>` — saved to `~/Library/Application Support/ngrok/ngrok.yml`; the account's domain is `gratify-polyester-talon.ngrok-free.dev`
4. Ran `ngrok http 3000` and opened the tunnel URL — the page loaded, but login failed with "can't reach server" because the app was still calling the API at `localhost:4000`
5. Made the app work through the tunnel (code changes, now shared in the repo): the frontend dev server forwards `/api` to the backend, a blank `PUBLIC_API_URL` means "use the page's own address", and the backend accepts sign-ins from `TUNNEL_URL`
6. Set the three `.env` values from "One-time setup" above and restarted both servers — login then worked through the tunnel
7. Added `scripts/dev-servers.sh` (`bun run dev:restart --ngrok` / `dev:stop`) so the tunnel starts and stops with the dev servers

## Resend (email notifications)

The app emails every submitted shift report and these announcements — new arrival, pending adoption, adopted, back available, returned to RCC, kennel move requested, kennel needs reset, and manual posts — all to one address, `NOTIFICATION_TO`. It also emails invite and password-reset links to individual users. With the email settings blank, emails are printed to the backend log instead of sent, which is fine for most dev work. Nothing is ever sent under `bun test`.

Resend replaced SendGrid in Dec 2026, when SendGrid's trial ended: its paid plans cost far more than this app's few emails a day justify. The app calls Resend's HTTPS API (Railway's Hobby plan blocks outbound SMTP, so an SMTP relay wouldn't work).

**Free plan limits:** 3,000 emails a month and **100 a day** (the day resets at midnight UTC), one domain. Production, staging and local testing all count against the same account's quota. A send over quota fails with `daily_quota_exceeded` / `monthly_quota_exceeded`; the app records it like any other failure and retries every 5 minutes up to 5 times, which won't outlast a daily reset. If the app ever gets near the limits, Resend's Pro plan removes the daily cap.

> **Other developers:** the Resend account is Sandy's. To get real emails, create your own free Resend account (steps below) — or leave the settings blank. Outside production, always point `NOTIFICATION_TO` at your own address, never the org's Google Group.

### Setting up (one-time)

- Sign up at [resend.com](https://resend.com)
- **Domains → Add Domain** — adds DNS records that authorize Resend to send for the domain (for `7cornerscats.com`, in Cloudflare; see [Allowing Resend to send as `@7cornerscats.com`](#allowing-resend-to-send-as-7cornerscatscom)). Without a verified domain, Resend only sends from `onboarding@resend.dev` to your own account's address, which is enough to try it locally.
- **API Keys → Create API Key** → permission **Sending access** (optionally limited to the one domain). The key is shown once, so copy it straight into `backend/.env` (and Railway's variables for production and staging)

### `backend/.env`

- `RESEND_API_KEY=re_…` — the API key
- `EMAIL_FROM=` — an address on the verified domain, e.g. `"7 Corners Cats <noreply@7cornerscats.com>"`
- `NOTIFICATION_TO=` — where every notification goes; your own address in dev
- All three must be set — if any is blank, the app quietly falls back to printing emails to the log
- Restart after changing them: `bun run dev:restart` (the mailer is set up once at startup)

### Testing & troubleshooting

- **Submit** a shift report (saving a draft doesn't email) — the email goes out within seconds
- `tail -f backend.log` — watch for `[mailer] (not sent — console mailer)` (settings not loaded) or `[notifications] failed to send` (Resend rejected it; the error name, e.g. `validation_error` or `daily_quota_exceeded`, is in the message)
- Resend → **Emails** lists every send with its delivery status (delivered, bounced, …)
- A failed send is saved on the report/announcement (`emailLastError`, `emailAttempts`) and retried every 5 minutes, up to 5 attempts
- Turning email on sends **every** submitted report and announcement that was never emailed — on a database with lots of old test data, that can be a burst of emails (and can use up the 100-a-day free quota)
- Links inside the emails use `FRONTEND_URL` (`http://localhost:3000` in dev), so they only open on this Mac

## Sentry (error monitoring)

Collects errors, performance traces, and logs from the backend and the browser, plus Session Replay (a video-like recording of what the user did) for frontend sessions. Each error is linked to the request, route, and line that caused it. There are two Sentry projects, one per side: **`lostdog-server`** (Bun SDK) and **`lostdog-frontend`** (React SDK), in the `foglight-innovations` organization. With the DSNs blank, Sentry never starts and errors only go to the log. Nothing is reported under `bun test`.

> **Other developers:** the `foglight-innovations` organization is Sandy's. Either leave the Sentry settings blank, or ask Sandy for the two DSNs so your local errors show up in the shared projects (they'll be tagged `development`). DSNs only allow *sending* events, so they're safe to share. Auth tokens can read and change the account: make your own (steps below) and never share or commit one.

### How it works

- **Backend:** `backend/src/instrument.ts` calls `Sentry.init`. The `dev` and `start` scripts load it with `bun --preload ./src/instrument.ts` so it runs before any other module. `Sentry.setupExpressErrorHandler(app)` in `index.ts` reports unhandled route errors, then hands them to the existing last-resort handler, which still never sends stack traces to the client.
- **Frontend:** `frontend/src/instrument.ts` is the first import in `frontend.tsx`. It sets up:
  - Tracing named after the matched route (e.g. `/cats/:id`), via `withSentryReactRouterV7Routing` wrapping `<Routes>` in `App.tsx`
  - Session Replay for 10% of sessions, and for 100% of sessions that hit an error
  - React 19's `createRoot` error hooks (`onUncaughtError`, `onCaughtError`, `onRecoverableError`)
  - Trace headers on API requests (`tracePropagationTargets: [API_BASE]`), so a frontend action and the backend request it caused show up as one trace
- **Sampling:** every trace locally, 10% in production (`NODE_ENV=production` on the backend, a production `vite build` on the frontend). Logs are sent by default in SDK v11 (there's no `enableLogs` option).
- **Environment** defaults to `development`/`production` (backend, from `NODE_ENV`) and Vite's mode (frontend); the `*_ENVIRONMENT` settings override it.
- **Source maps:** production frontend code is minified, so without source maps a browser stack trace is unreadable. When `SENTRY_AUTH_TOKEN` is set at build time, `@sentry/bundler-plugins/vite` (last in `vite.config.ts`'s plugins) builds hidden source maps, uploads them to `lostdog-frontend`, and deletes the `.map` files from `dist/` so they never ship. The service worker's own maps are turned off (`workbox.sourcemap: false`), because it's written after that cleanup runs. Without the token the build emits no source maps at all. The backend needs none: Bun runs the TypeScript directly, so its stack traces already point at real `src/` lines.

### Setting up (one-time)

- Sign up at [sentry.io](https://sentry.io) and create an organization (the free Developer plan covers this app)
- **Allowed Domains** (**Settings → Projects → [project] → Security & Privacy**) is `*` on both projects, which accepts browser events from any origin. If it's ever narrowed, it must include the app's address (`7cornerscats.com`), or frontend errors are silently dropped. Check it from the terminal with `sentry api /projects/foglight-innovations/lostdog-frontend/` and look at `allowedDomains`.
- Create two projects: one with platform **Bun** (`lostdog-server`), one with **React** (`lostdog-frontend`). Each project's DSN is under **Settings → Projects → [project] → Client Keys (DSN)**.
- For source map uploads, create a token at **Settings → Developer Settings → Organization Tokens → Create New Token** (for this org: [foglight-innovations.sentry.io/settings/auth-tokens](https://foglight-innovations.sentry.io/settings/auth-tokens/)). It's shown once, so copy it straight into `frontend/.env`. A personal token (**User Settings → Personal Tokens**) also works if it has **Project: Read & Write** and **Release: Admin**.
- Optional: the Sentry CLI (`curl -fsSL https://cli.sentry.dev/install | bash`, then `sentry auth login`) lets you list and view issues from the terminal. The app doesn't need it.

### `backend/.env`

- `SENTRY_DSN=` — the `lostdog-server` DSN. Blank turns backend reporting off.
- `SENTRY_ENVIRONMENT=` — optional override (e.g. `staging`)
- `SENTRY_RELEASE=` — optional; set it at deploy time (e.g. to the git SHA) so issues link to a release
- Restart after changing them: `bun run dev:restart` (Sentry starts once, at startup)

### `frontend/.env`

- `PUBLIC_SENTRY_DSN=` — the `lostdog-frontend` DSN. Built into the browser bundle, which is fine: DSNs are public by design.
- `PUBLIC_SENTRY_ENVIRONMENT=` / `PUBLIC_SENTRY_RELEASE=` — optional, as on the backend. The release also names the source map upload; when blank, the plugin uses the current git commit SHA.
- `SENTRY_AUTH_TOKEN=` — build-time only. It has no `PUBLIC_` prefix, so it never reaches the browser. In production, set it as a build secret on the CI/hosting platform rather than in a file.
- `PUBLIC_*` values are baked in at build time, so restart the dev server (`bun run dev:restart`) or rebuild after changing them

### Testing & troubleshooting

- **Backend:** temporarily add a route that throws, e.g. `app.get("/api/sentry-test-error", () => { throw new Error("Sentry test error " + Date.now()); });` above `setupExpressErrorHandler`, call it, then check the `lostdog-server` Issues page (usually under 30 seconds). Remove the route afterwards.
- **Frontend:** with the app open, run `setTimeout(() => { throw new Error("Sentry frontend test error") })` in the browser console, then check `lostdog-frontend`
- **From the terminal** (Sentry CLI): `sentry issue list foglight-innovations/lostdog-server --period 1h`, then `sentry issue view <SHORT-ID>`. The table cuts long titles off, so add `--json` before grepping for a message.
- **Source maps:** `cd frontend && bun run build` with the token set. The build output should show the Sentry plugin uploading, and `dist/` should have no `.map` files left. Uploads are listed in Sentry under **Settings → Projects → lostdog-frontend → Source Maps**. An uploaded map only affects errors from that build onward.
- **Nothing arrives:** check the DSN is in the right `.env` (server DSN in `backend/.env`, frontend DSN in `frontend/.env`) and that you restarted. A backend started without the `--preload` scripts (e.g. plain `bun src/index.ts`) never calls `Sentry.init`.
- **`[Sentry] No diagnostics-channel injection detected` warning:** harmless for errors. On Bun older than 1.4.6, Sentry can't record automatic Express/Prisma spans, but errors and the spans around `fetch`/HTTP still work. After upgrading Bun to 1.4.6+, adding `--preload @sentry/bun/import` to the scripts turns those spans on.
- **`Discarded session because of missing or non-string release`:** only release-health sessions are dropped while `SENTRY_RELEASE` is blank. Errors still send.

### How it was set up on this machine (Sandy, Nov 2026)

1. Started from Sentry's onboarding "hand off to an agent" flow. Claude Code installed the Sentry CLI (v0.50.0, to `~/.local/bin/sentry`; the installer also added zsh completions to `~/.zshrc` and agent skills to `~/.agents/skills/`) and signed it in with the one-time handoff code.
2. Created the projects `lostdog-server` (Bun) and `lostdog-frontend` (React) in `foglight-innovations`, and put their DSNs in `backend/.env` (`SENTRY_DSN`) and `frontend/.env` (`PUBLIC_SENTRY_DSN`)
3. Installed `@sentry/bun` and `@sentry/react` (both 11.16.0) and `@sentry/bundler-plugins` (frontend dev dependency), and wired them in as described in "How it works" (PR #43)
4. Verified end to end:
   - A temporary backend route that threw reached `lostdog-server` with readable `src/index.ts` frames. The route was then removed.
   - An uncaught error thrown in the running dev frontend reached `lostdog-frontend`
   - The test issues were resolved in Sentry
5. The diagnostics-channel warning showed up because this machine runs Bun 1.4.2. Errors were captured regardless.
6. Created an organization token and added it to `frontend/.env` as `SENTRY_AUTH_TOKEN`, then ran `bun run build` in `frontend/`. The plugin logged `Successfully uploaded source maps to Sentry`, and Sentry lists the bundle for `lostdog-frontend`. With `PUBLIC_SENTRY_RELEASE` blank, the plugin named the release after the current git commit SHA.
   - The first build left `sw.js.map` and `workbox-*.js.map` in `dist/`: the PWA plugin writes the service worker *after* the Sentry plugin has deleted the `.map` files. Fixed by setting `workbox.sourcemap: false` in `vite.config.ts`. Now no `.map` files remain after a build.
7. Still to do in Phase 9: set the DSNs, `NODE_ENV=production`, `SENTRY_RELEASE`/`PUBLIC_SENTRY_RELEASE`, and `SENTRY_AUTH_TOKEN` in the deployed environment and build

## Railway (production hosting)

Runs the production app: one service built from the root `Dockerfile`, where Express serves both `/api` and the built frontend, plus Railway's managed Postgres. Railway handles HTTPS, deploys, and restarts. It builds straight from GitHub: every push to `main` triggers a build, then the new container runs `prisma migrate deploy` before starting, and a health check gates the switch-over. The step-by-step deploy, the full variable list, and the gotchas are in [`deployment.md`](deployment.md). This section covers the account and its access to GitHub.

### How it works

- **Code access** goes through Railway's **GitHub App**, installed on the GitHub account that owns the repo. The app is what lets Railway read the code and receive push events for auto-deploys. If the app loses access, auto-deploy can't be enabled and the repo disappears from Railway's repo picker.
- **Settings** are Railway *service variables* set in the dashboard. Production has no `.env` files: `.dockerignore` keeps local ones out of the image. Variables can reference each other, e.g. `DATABASE_URL=${{Postgres.DATABASE_URL}}` or `https://${{RAILWAY_PUBLIC_DOMAIN}}`.
- **Build-time vs run-time:** a Dockerfile build only sees a variable if the `Dockerfile` declares it with `ARG`. Ours declares `PUBLIC_SENTRY_DSN`, `PUBLIC_SENTRY_ENVIRONMENT`, `PUBLIC_ENVIRONMENT_LABEL`, `SENTRY_AUTH_TOKEN`, and `RAILWAY_GIT_COMMIT_SHA`. Everything else is read when the app starts.
- **Billing** is usage-based (CPU, memory, storage, and egress) on top of the plan fee.
- **Staging** is a second Railway *environment* (`staging`) in the same project, live at **`https://staging.7cornerscats.com`**, deployed from the `staging` branch with its own Postgres, R2 bucket (`lostdog-photos-staging`) and auth secret; `PUBLIC_ENVIRONMENT_LABEL=TEST` gives it a TEST banner and keeps search engines out. Setup: [`deployment.md`](deployment.md#staging-environment-internet-reachable-test-copy).

### Setting up (one-time)

1. Sign up at [railway.com](https://railway.com). Signing in with GitHub links the accounts in one step. Otherwise, connect GitHub under **Account Settings → Account Integrations → GitHub**.
2. Install the **Railway GitHub App** on the account that owns `lostdog`:
   - Open **[github.com/apps/railway-app/installations/new](https://github.com/apps/railway-app/installations/new)** directly. Railway's **New Project → Deploy from GitHub repo → Configure GitHub App** link goes to the same page.
   - Choose the owning account (or the organization, if the repo moves to one; an org owner must then approve the install)
   - Under **Repository access**, pick **Only select repositories → lostdog**, then **Install**
   - **Pick the right app:** it's **Railway App** by **`railwayapp`**, and its URL starts with `github.com/apps/`. Searching GitHub also turns up "Deploy to Railway" and similar **GitHub Actions** (`github.com/marketplace/actions/…`). Those are CI steps that push to Railway with an API token, often from third parties. They don't give Railway repo access, so don't install them.
3. Create the project from the repo and finish setup per [`deployment.md`](deployment.md#one-time-setup)
4. Optional: install the CLI (`brew install railway`, then `railway login` and `railway link` from the repo root). You need it for `railway ssh`, which is how `bun run create-admin` is run inside the container, and it's handy for `railway logs`.

- **No `railway.json`:** Railway deprecated "Config as Code" (`railway.json`/`railway.toml`). Services created after 2026-08-28 can't opt in, and existing files stop being read on 2026-12-01. Its replacement, "Infrastructure as Code" (`.railway/railway.ts`, applied with `railway config plan`/`apply` from the CLI), isn't used here. Migrations run inside the container instead, and the two remaining settings (health check path, restart policy) are set in the dashboard; see [`deployment.md`](deployment.md#one-time-setup) step 4b.

### Testing & troubleshooting

- **Repo missing from Railway's list:**
  - Check **GitHub → Settings → Applications → Installed GitHub Apps → Railway → Configure** and confirm `lostdog` is under Repository access with no pending permission requests
  - Then click **Refresh** in Railway's repo picker. Railway can take a few minutes to see changes.
- **Auto-deploy won't turn on:** a project member needs a connected GitHub account with write access to the repo, and the app needs access as above. As a last resort, disconnect and reconnect the repo in the service settings, or uninstall and reinstall the app.
- **A deploy failed:** the dashboard has separate logs for each stage:
  - **Build logs:** the `Dockerfile` stages
  - **Deploy logs:** the migration output, then the app's own startup, e.g. the `[storage] …` line
  - A failed health check means `/api/health` didn't return 200, usually because the database is unreachable
- **The first deploy fails:** that's expected until the service variables are set (see [`deployment.md`](deployment.md#one-time-setup))
- Docs: [docs.railway.com](https://docs.railway.com)

### How it was set up (Sandy, Nov 2026)

1. Connected GitHub to Railway via the **Railway App** (`github.com/apps/railway-app`), limited to `lostdog`. A GitHub search also surfaced the "Deploy to Railway" Action, which is the wrong one (see step 2 above).
2. Created the project from the repo plus a Postgres service. Decided on `app.7cornerscats.com` as the address; notifications go to a personal address until launch, then to the Google Group.
3. The variables were first copied from the dev `.env` files and had to be redone per [`deployment.md`](deployment.md#one-time-setup) step 4: localhost URLs, the dev auth secret, seed passwords, and `TUNNEL_URL` don't belong in production, and the `S3_*` vars were missing.
4. Created the production R2 bucket and token (R2 section, step 8). The first deploy then refused to start until all four `S3_*` vars were set, as designed.
5. **`railway.json` was ignored:** Railway had deprecated Config as Code, and a service created after 2026-08-28 can't opt in, so the pre-deploy migration never ran and the app started on an empty database (`table public.pending_storage_delete does not exist`). Fixed by having the container run `prisma migrate deploy` itself on startup and deleting `railway.json` (PR #47). The health check path (`/api/health`) and restart policy (On Failure) are set in the dashboard.
6. Next deploy: all 22 migrations applied, but every request failed with `Invalid base URL: https://`: the service had no public domain yet, so `${{RAILWAY_PUBLIC_DOMAIN}}` was empty. Railway's log only showed an empty "promise rejected" header; the actual error was found in Sentry (LOSTDOG-SERVER-4). **Generate Domain** was greyed out until the port box had `8080` in it. That produced `lostdog-production.up.railway.app`, and the deploy passed its health check.
7. Created the first Admin with `railway ssh` → `bun run create-admin` (run from the Mac's own Terminal, so the temporary password didn't end up in any chat or log).
8. Added `app.7cornerscats.com` as a custom domain (port 8080) with its `CNAME` (`app` → `lostdog-production.up.railway.app`) and `_railway-verify` `TXT` in GoDaddy, default TTL. Railway verified it and issued a Let's Encrypt certificate.
9. Sign-in on `app.7cornerscats.com` then failed with `403 Invalid origin` while the railway.app address worked: `BETTER_AUTH_URL`/`FRONTEND_URL` still used `${{RAILWAY_PUBLIC_DOMAIN}}`, which keeps resolving to the railway.app domain. Setting both to the literal `https://app.7cornerscats.com` fixed it, and the railway.app address now rejects sign-ins, as intended.
10. Enabled scheduled Postgres backups (Postgres service → **Backups** tab); see [`deployment.md`](deployment.md#database-backups) for the schedules, what a restore does, and the restore drill.
11. Ran the production smoke test on `app.7cornerscats.com` (add a volunteer, shift report with a photo, notification email). Sentry showed no new errors in `lostdog-server` or `lostdog-frontend`; the two issues left over from setup (LOSTDOG-SERVER-3, the missing `S3_*` vars, and LOSTDOG-SERVER-4, `Invalid base URL`) hadn't recurred since their fixes and were marked resolved, so a recurrence will show as a regression.
12. Still to do: the restore drill (dump → local scratch database) and switching `NOTIFICATION_TO` to the Google Group at launch. Plan and region: record here.
13. Nov 28, 2026: moved the app to the bare `https://7cornerscats.com`, with `app.` 301-redirecting there. DNS moved from GoDaddy to Cloudflare so the bare domain could point at Railway. Details: [How DNS moved to Cloudflare](#how-dns-moved-to-cloudflare-sandy-nov-28-2026) and [The app's address](#the-apps-address).

### How staging was set up (Sandy, Dec 2, 2026)

Following [`deployment.md`](deployment.md#staging-environment-internet-reachable-test-copy):

1. PR #103 (TEST banner, noindex, these docs) merged into `main`, then the `staging` branch was created from it. Creating the branch first would have left staging without the banner code.
2. Created the `lostdog-photos-staging` R2 bucket and an **Object Read & Write** token scoped to that bucket only (R2 overview → **Manage API tokens**, not **My Profile → API Tokens**). The keys went only into Railway's staging variables, never `backend/.env`.
3. In Railway: *New Environment* → `staging`, **Duplicate** production; the app service's *Settings → Source* branch set to `staging` (it had inherited `main`, so every push to `main` would have deployed both).
4. **Two domains:** duplicating had already generated `lostdog-staging-9f6d4a0f.up.railway.app`, and a second, `lostdog-staging.up.railway.app`, was added by hand. With two domains, `${{RAILWAY_PUBLIC_DOMAIN}}` matches only one and sign-in fails on the other, so the auto-generated one was deleted and the URLs written out literally.
5. Overrode the copied variables (new `BETTER_AUTH_SECRET`, staging URLs, staging bucket and token, personal `NOTIFICATION_TO`, `(TEST)` sender name) and added three production doesn't have: `SENTRY_ENVIRONMENT`, `PUBLIC_SENTRY_ENVIRONMENT` (`staging`) and `PUBLIC_ENVIRONMENT_LABEL` (`TEST`).
6. **The first deploy didn't pick up the variables:** health was fine, but there was no `X-Robots-Tag`, `/robots.txt` returned the app shell, and the bundle had the same hash as production's (no `"TEST"` inlined). A **Redeploy** after the variables were saved fixed all three. Since `PUBLIC_*` values are baked in at build time, check the bundle after changing one: `curl -s <host>/assets/<index-…>.js | grep -c '"TEST"'`.
7. `railway ssh` (after `railway environment staging` and `railway status`) → `bun run create-admin` and `bun run seed-kennels`.
8. Added `staging.7cornerscats.com` as a custom domain (port 8080): Railway gave it its own target, `dt3qjh2x.up.railway.app`, added in Cloudflare as a **DNS only** `CNAME` plus the `_railway-verify` `TXT`. After the green check, `BETTER_AUTH_URL`/`FRONTEND_URL` were switched to `https://staging.7cornerscats.com` and redeployed. Verified: health OK, `x-robots-tag: noindex, nofollow`, sign-in probe `401` on the custom domain and `403 Invalid origin` on the railway.app one (as intended); production unchanged (no `X-Robots-Tag`).

## Better Auth (sign-in & sessions)

Handles email/password sign-in, sessions, and the user's role. Unlike everything else in this doc, it's an npm library (`better-auth`, in both `backend` and `frontend`), not a hosted service. There's no account to create, and all its data lives in our own Postgres.

### Where it lives

- `backend/src/lib/auth.ts` — server config:
  - Prisma adapter
  - Email/password with **sign-up disabled**: only an Admin creates accounts, from the Users page
  - The extra `role` (`Volunteer` | `Admin`) and `deactivatedAt` user fields
  - A hook that blocks sign-in for deactivated users
  - `trustedOrigins` (`FRONTEND_URL`, plus `TUNNEL_URL` for ngrok)
- `backend/src/index.ts` — mounts it at `/api/auth/*`. It must stay **before** `express.json()`, because Better Auth reads the raw request body itself.
- `backend/src/middleware/requireAuth.ts` / `requireAdmin.ts` — protect API routes using the session
- `frontend/src/lib/auth-client.ts` — the React client (`authClient.useSession()`, `signIn`, `signOut`). It types the extra user fields from the server config.
- Tables: `user`, `session`, `account` (holds the password hash), `verification`. They use `snake_case` columns like the rest of the schema, and keep Better Auth's `String` IDs (see `CLAUDE.md`). Sessions are stored in the database, not in JWTs, so deleting a `session` row signs that device out.

### `backend/.env`

- `BETTER_AUTH_SECRET=` — signs session cookies. Generate one with `openssl rand -base64 32`. Use a different value per environment and never commit it. Changing it signs everyone out.
- `BETTER_AUTH_URL=http://localhost:4000` — the backend's own public URL. In production it's the app's URL, since the backend serves the frontend from the same origin.
- `FRONTEND_URL=http://localhost:3000` — sign-in requests are only accepted from this origin (plus `TUNNEL_URL`)
- Seeded accounts: `bun run seed` creates the admin and volunteer from `SEED_ADMIN_*` / `SEED_VOLUNTEER_*`

### Troubleshooting

- "Invalid origin" / `403` on sign-in — the page's origin isn't `FRONTEND_URL` or `TUNNEL_URL`. Restart the backend after changing either.
- Signed in but every API call returns `401` — the session cookie isn't being sent. Usually the frontend and backend are on different sites (e.g. the tunnel without a blank `PUBLIC_API_URL`); see the ngrok gotchas above.
- `429 Too Many Requests` on sign-in — the sign-in rate limit (20 attempts per 15 minutes, `signInLimiter` in `index.ts`). It only applies in production; in dev it's skipped.
- "This account has been deactivated." — the user is deactivated (`user.deactivated_at` is set). An Admin can reactivate them from the Users page (Inactive filter).
- Locked out of every Admin account in dev — `bun run seed` resets the seeded admin from `SEED_ADMIN_EMAIL`/`SEED_ADMIN_PASSWORD`
- Docs: [better-auth.com/docs](https://www.better-auth.com/docs). Check the docs for the version in `package.json` before changing config, since options move between releases.
