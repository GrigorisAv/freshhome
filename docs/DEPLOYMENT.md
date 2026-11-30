# FreshHome — Deployment (Railway), Releases, Backups

FreshHome ships as **one Railway service** that serves the API (`/api/v1`), WebSockets (`/socket.io`, namespace `/realtime`) and the PWA (everything else) from the same origin, plus a **Railway PostgreSQL** database. Nothing important is stored in the container, which Railway treats as ephemeral.

> Nothing in this repository deploys automatically, buys services or enables live payments. Every step below is yours to run.

## 1. One-time setup

1. **Repository.** The code is on GitHub (GrigorisAv/freshhome, branch `main`). Step-by-step staging setup: **docs/RAILWAY_STAGING.md**.
2. **Railway project.** New Project → Deploy from GitHub repo. `railway.json` selects `apps/api/Dockerfile` and the `/health` health check.
3. **Environments.** Railway → Settings → Environments: create **staging** and **production** (development stays local).
   - staging deploys from the `staging` branch; production deploys from `main`.
   - Each environment gets **its own PostgreSQL plugin**. Staging never uses production data.
4. **Variables** (per environment; the full list is in `apps/api/.env.example`). `npm run railway:vars` prints a ready-to-paste block with fresh secrets; run it once per environment:
   | Variable | staging | production |
   |---|---|---|
   | `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` | `${{Postgres.DATABASE_URL}}` |
   | `NODE_ENV` / `APP_ENV` | `production` / `staging` | `production` / `production` |
   | `JWT_ACCESS_SECRET` | new random value | **different** random value |
   | `TOTP_ENCRYPTION_KEY` | new 32-byte key | **different** key. Back it up: losing it disables every 2FA enrolment |
   | `APP_PUBLIC_URL` | `https://staging.<domain>` | `https://app.<domain>` |
   | `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` | **test** keys | test keys until launch approval, then live keys |
   | `STRIPE_LIVE_MODE_APPROVED` | `false` | `true` only after the launch checklist is signed off |
   | `SUPERADMIN_EMAIL` | your e-mail | your e-mail |
5. **Custom domain and HTTPS.** Service → Settings → Networking → Custom Domain → add `app.<domain>` and create the CNAME Railway shows. Railway issues and renews TLS certificates automatically. Then set `APP_PUBLIC_URL`.
6. **First deploy.** The container runs `prisma migrate deploy` and then starts. Check `https://app.<domain>/health/ready`.
7. **Super administrator.** Open a shell inside the running container with the Railway CLI (`railway run` would run the command on your own computer, which cannot reach Railway's private database address):
   ```bash
   railway link            # pick the project + environment
   railway ssh             # opens a shell in /repo/apps/api
   npm run admin:provision # inside that shell; uses SUPERADMIN_EMAIL
   ```
   Open the printed one-time link (valid 24 hours), set a password, then go to **Profile → Security → Two-step verification**. Admin pages stay locked until 2FA is on.

## 2. Release process (no app stores)

1. Work on a feature branch → open a PR into `staging` → CI runs the tests, the typecheck and a Docker build.
2. Merge to `staging` → Railway deploys staging → run the manual test matrix (LAUNCH_CHECKLIST.md §Testing) on real phones.
3. Merge `staging` → `main` → Railway deploys production.
4. **Users get the update automatically.** The service worker detects the new build (content-hashed version) and shows "Υπάρχει νέα έκδοση — Ενημέρωση". It never reloads on its own, so an active shopping session is never interrupted.
5. Bump `version` in `apps/mobile/app.json` and record the change in `docs/RELEASE_NOTES.md`.

CI is in `.github/workflows/ci.yml`: tests, typecheck and a build of the Docker image on every push and pull request.

## 3. Database migrations

- Migrations are forward-only SQL in `apps/api/prisma/migrations/`, applied automatically on deploy.
- **Before every production deploy that includes a migration:** take a manual backup (below), and deploy to staging first.
- Migrations are written to be **additive** (new tables, nullable or defaulted columns). Destructive changes take two releases: stop using the column, then drop it.
- Migration 2 (`20261129120000_saas_billing_admin`) is purely additive and was verified against the existing development data.

## 4. Rollback

| Situation | Action |
|---|---|
| Bad release, no migration | Railway → Deployments → previous deployment → **Redeploy** (one click, about a minute) |
| Bad release with an additive migration | Redeploy the previous image; the extra columns and tables are ignored by the old code |
| Data corruption | Restore from backup into a **new** database, verify, then switch `DATABASE_URL` (see §5) |
| Bad PWA build only | Redeploy the previous release. Clients see a new version prompt and get the old (fixed) build |

## 5. Backups and restore

- **Railway backups:** enable scheduled backups on each PostgreSQL service (daily, 7+ days retained).
- **Off-platform copy (recommended):** a daily Railway cron service or GitHub Action:
  `pg_dump --format=custom "$DATABASE_URL" | gzip > freshhome-$(date +%F).dump.gz` → upload to S3-compatible storage (Cloudflare R2, Backblaze B2) with encryption and a 30-day lifecycle.
- **Restore drill (monthly):**
  ```bash
  createdb freshhome_restore_test
  gunzip -c freshhome-YYYY-MM-DD.dump.gz | pg_restore --no-owner --clean -d "$RESTORE_URL"
  DATABASE_URL="$RESTORE_URL" node apps/api/dist/src/main.js   # then GET /health/ready
  ```
- **What is not in the database:** `TOTP_ENCRYPTION_KEY` and `JWT_ACCESS_SECRET`. Keep them in a password manager. A restore without the TOTP key forces every admin and user to re-enrol 2FA.

## 6. Observability

- Structured logs go to stdout, so Railway's log explorer works. Errors (5xx) log a stack trace server-side only; clients get `{code, message}` with no internals.
- `GET /health` is liveness; `GET /health/ready` checks the database.
- Recommended before launch: an uptime monitor on `/health/ready` and Stripe webhook failure e-mails (Stripe Dashboard → Developers → Webhooks).

## 7. Scaling notes

- Up to one instance needs nothing extra. For two or more instances, add Redis and `@socket.io/redis-adapter` so real-time events reach every instance.
- Rate limits are per instance (in-memory). Use a Redis store for the throttler when scaling out.

## Reminders and Web Push

- The reminder scheduler runs inside the API (`REMINDERS_ENABLED`, default on; `REMINDER_TICK_SECONDS`, default 300). Running several instances is safe: each reminder is claimed once through a unique database key.
- Generate **separate** VAPID keys for staging and production: `npx web-push generate-vapid-keys`. Set `WEB_PUSH_PUBLIC_KEY`, `WEB_PUSH_PRIVATE_KEY` (secret) and `WEB_PUSH_SUBJECT` (`mailto:` your support address) as Railway variables. Never commit them.
- Rotating the keys invalidates existing browser subscriptions; users re-enable notifications from the settings screen.
- Without keys, reminders still appear in the in-app inbox and the settings screen says device notifications are not set up.

## E-mail (verification, password reset, invitations, account activation)

FreshHome sends only transactional e-mail. **On Railway, use a provider's HTTPS API (`MAIL_DRIVER=api`)**: Railway blocks outbound SMTP on its Trial and Hobby plans (only Pro and above allow it). SMTP (`MAIL_DRIVER=smtp`) still works on hosts that allow it.

1. **Pick a provider.** Supported over HTTPS: **Brevo** (EU company, recommended for GDPR), **Resend** and **Postmark**. All have free or entry tiers that are enough to start; check their current limits. Sign the provider's DPA (GDPR).
2. **You need a domain you own** (e.g. `freshhome.gr`). Verify it with the provider and add the DNS records it gives you:
   - **SPF**: a TXT record including the provider (one SPF record per domain; merge if you already have one).
   - **DKIM**: the CNAME/TXT keys the provider generates.
   - **DMARC**: start with `_dmarc  TXT  "v=DMARC1; p=none; rua=mailto:dmarc@your-domain"`, then move to `p=quarantine` once reports look clean.
   - Prefer a subdomain such as `mail.your-domain` so marketing tools never affect transactional delivery.
   - A free address (Gmail, Outlook) as the sender does not work reliably: those domains' DMARC rules send it to spam or reject it.
3. **Create an API key** with permission to send only. On Brevo, turn off **Authorised IPs** for it (Security settings): Railway has no fixed IP address.
4. **Railway variables** (staging and production separately, different keys):
   ```
   MAIL_DRIVER=api
   MAIL_API_PROVIDER=brevo            # or resend, postmark
   MAIL_API_KEY=...                   # secret
   MAIL_FROM=FreshHome <no-reply@mail.your-domain>
   MAIL_REPLY_TO=support@your-domain
   ```
   SMTP instead (hosts that allow it): `MAIL_DRIVER=smtp`, `SMTP_HOST`, `SMTP_PORT` (587, or 465 with `SMTP_SECURE=true`), `SMTP_USER`, `SMTP_PASS`.
5. **Test it** in the running container: `railway ssh`, then `npm run mail:test -- --to=you@your-address`. It sends a branded test e-mail and explains the usual errors (wrong key, unverified domain, blocked IP, blocked SMTP port).
6. The API refuses to start with `MAIL_DRIVER=api` without a provider and key (or `smtp` without credentials), and in production with a placeholder sender address.
7. Behaviour: TLS always (HTTPS, or SMTP with TLS required); one retry on failure; failures are logged with the recipient masked; e-mail bodies (which contain one-time links) and keys are never logged. A failed e-mail never breaks sign-up or reset; the user can ask again.
