# FreshHome — Deployment (Railway), Releases, Backups

FreshHome ships as **one Railway service** that serves the API (`/api/v1`), WebSockets (`/socket.io`, namespace `/realtime`) and the PWA (everything else) from the same origin, plus a **Railway PostgreSQL** database. Nothing important is stored in the container, which Railway treats as ephemeral.

> Nothing in this repository deploys automatically, buys services or enables live payments. Every step below is yours to run.

## 1. One-time setup

1. **Install Git and create the repository.** Git is not installed on the development machine, so the current checkpoint is `backups/freshhome-20261129-phase1-foundation.zip`.
   ```bash
   git init && git add . && git commit -m "FreshHome SaaS foundation"
   git branch -M main && git remote add origin git@github.com:<you>/freshhome.git && git push -u origin main
   git checkout -b staging && git push -u origin staging
   ```
2. **Railway project.** New Project → Deploy from GitHub repo. `railway.json` selects `apps/api/Dockerfile` and the `/health` health check.
3. **Environments.** Railway → Settings → Environments: create **staging** and **production** (development stays local).
   - staging deploys from the `staging` branch; production deploys from `main`.
   - Each environment gets **its own PostgreSQL plugin**. Staging never uses production data.
4. **Variables** (per environment; the full list is in `apps/api/.env.example`):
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
7. **Super administrator.** From your machine with the Railway CLI:
   ```bash
   railway link            # pick the project + production environment
   railway run --service <api-service> npm run admin:provision -w @freshhome/api
   ```
   Open the printed one-time link (valid 24 hours), set a password, then go to **Profile → Security → Two-step verification**. Admin pages stay locked until 2FA is on.

## 2. Release process (no app stores)

1. Work on a feature branch → open a PR into `staging` → CI runs `npm test` and `npm run typecheck` (add a GitHub Action; see below).
2. Merge to `staging` → Railway deploys staging → run the manual test matrix (LAUNCH_CHECKLIST.md §Testing) on real phones.
3. Merge `staging` → `main` → Railway deploys production.
4. **Users get the update automatically.** The service worker detects the new build (content-hashed version) and shows "Υπάρχει νέα έκδοση — Ενημέρωση". It never reloads on its own, so an active shopping session is never interrupted.
5. Bump `version` in `apps/mobile/app.json` and record the change in `docs/RELEASE_NOTES.md`.

Minimal GitHub Action (`.github/workflows/ci.yml`):
```yaml
on: [pull_request, push]
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 24 }
      - run: npm ci --ignore-scripts && npm rebuild prisma @prisma/engines
      - run: npm test && npm run typecheck
```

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

FreshHome sends only transactional e-mail, through any SMTP provider. No provider account has been created; choose one and add its credentials as Railway variables.

1. **Pick a provider** with an EU region if possible, for example Brevo (EU), Postmark, Amazon SES (eu-central-1) or Mailgun (EU). Volumes are small (a few e-mails per user per month), so free or entry tiers are usually enough to start. Sign the provider's DPA (GDPR).
2. **Verify your sending domain** with the provider and add the DNS records it gives you:
   - **SPF**: a TXT record including the provider (one SPF record per domain; merge if you already have one).
   - **DKIM**: the CNAME/TXT keys the provider generates.
   - **DMARC**: start with `_dmarc  TXT  "v=DMARC1; p=none; rua=mailto:dmarc@your-domain"`, then move to `p=quarantine` once reports look clean.
   - Prefer a subdomain such as `mail.your-domain` so marketing tools never affect transactional delivery.
3. **Railway variables** (staging and production separately): `MAIL_DRIVER=smtp`, `MAIL_FROM="FreshHome <no-reply@your-domain>"`, `MAIL_REPLY_TO=support@your-domain`, `SMTP_HOST`, `SMTP_PORT` (587, or 465 with `SMTP_SECURE=true`), `SMTP_USER`, `SMTP_PASS` (secret).
4. The API refuses to start with `MAIL_DRIVER=smtp` and missing credentials, or in production with a placeholder sender address.
5. Behaviour: TLS is required, one retry on failure, failures are logged with the recipient masked, and e-mail bodies (which contain one-time links) are never logged. A failed e-mail never breaks sign-up or reset; the user can ask again.
