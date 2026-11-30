# Railway staging — step by step

Staging is a private copy of FreshHome on the internet, with its own database, used to test before real customers. Nothing here charges anyone: no live payments, test-only secrets.

**What was checked before writing this (30/11/2026):** the exact Docker image Railway builds was built and run against PostgreSQL 16. All 7 migrations applied, `/health` and `/health/ready` returned 200, the PWA and API were served from one address, the admin link was created, and the preflight check passed everything except e-mail (expected until a provider is chosen). Not yet tried on Railway itself.

**Cost:** Railway needs an account; new accounts get trial credit, then a paid plan (check railway.com/pricing). One small service plus one PostgreSQL database is the smallest setup. A custom domain is optional for staging: Railway's free `…up.railway.app` address has HTTPS.

## 1. Create the project (about 10 minutes)

1. Sign in at **railway.com** with your GitHub account.
2. **New Project → Deploy from GitHub repo → GrigorisAv/freshhome.** Allow the Railway GitHub app access to that repository only.
3. Railway reads `railway.json`: it builds `apps/api/Dockerfile` and uses `/health` as the health check. The first build fails or waits. That is expected: the variables are not set yet.
4. Rename the environment to **staging**: project **Settings → Environments**. Production comes later as a separate environment with its own database.
5. In the service's **Settings → Source**, the branch is `main`. Keep that for now: there is no production yet, so staging follows `main`. When production exists, staging moves to a `staging` branch (DEPLOYMENT.md §2).

## 2. Add the database

1. In the project: **+ Create → Database → PostgreSQL.** Keep the name **Postgres**, because the variables below refer to it as `${{Postgres.DATABASE_URL}}`.
2. In the database's settings, turn on **Backups** (daily). Staging data is test data, but this is the place to practise a restore.

## 3. Give it a public address

1. Service → **Settings → Networking → Generate Domain.** If it asks for a port, use the one the app logs (`FreshHome API listening on :NNNN`); Railway sets it through `PORT`.
2. Copy the address, for example `https://freshhome-staging.up.railway.app`.

## 4. Set the variables

1. On your computer, in the project folder (or in a Codespace terminal), run:
   ```
   npm run railway:vars -- --url=https://YOUR-ADDRESS.up.railway.app --email=YOUR@EMAIL
   ```
   It prints a block with **new random secrets** (session key, 2FA encryption key, push notification keys). Nothing is saved or sent anywhere.
2. Service → **Variables → Raw Editor**, paste the block, **Update Variables**. Railway redeploys.
3. Save `JWT_ACCESS_SECRET` and `TOTP_ENCRYPTION_KEY` in your password manager as "FreshHome staging". Losing the 2FA key means every admin has to set up 2FA again.
4. Never reuse these values for production: run the command again with `--target=production` when the time comes.

## 5. First deploy and your admin account

1. Watch **Deployments → View logs**. You should see `Applying migration …` seven times, then `FreshHome API listening`.
2. Open `https://YOUR-ADDRESS/health/ready`. It should say `{"status":"ok","database":"up"}`.
3. Install the Railway CLI on your computer (railway.com/docs → CLI), then:
   ```
   railway login
   ```
   ```
   railway link
   ```
   Pick the FreshHome project, the **staging** environment and the app service.
   ```
   railway ssh
   ```
   Inside that shell:
   ```
   npm run admin:provision
   ```
   It prints a one-time link (valid 24 hours). Open it, set a password, then **Profile → Security → two-step verification**. Admin pages stay locked until 2FA is on.
4. Still inside `railway ssh`, run the readiness check:
   ```
   npm run preflight -- --target=staging
   ```
   Expect one blocking item, e-mail, plus items to review: Stripe, business details and admin 2FA if you have not enrolled yet.

## 6. What staging can do before e-mail is connected

- You (the admin) can sign in and use everything; your account has free permanent access.
- **Nobody else can complete sign-up yet:** activation e-mails are not sent, and the shortcut used for phone testing is refused on staging on purpose. So staging is admin-only until the e-mail provider is connected.
- Payments are off until Stripe **test** keys are added.

## 7. Next, in this order

1. **E-mail provider** (DEPLOYMENT.md → E-mail): add the `MAIL_*` and `SMTP_*` variables. This unblocks sign-up, password reset and invitations.
2. **Stripe test mode** (BILLING_AND_ADMIN.md): `STRIPE_SECRET_KEY=sk_test_…`, a webhook to `https://YOUR-ADDRESS/api/v1/billing/webhook` and its `STRIPE_WEBHOOK_SECRET`, then link the plan prices in admin → Πλάνα.
3. **Business details** in admin → Ρυθμίσεις → Νομικά.
4. Run the preflight check again, then work through LAUNCH_CHECKLIST.md on real phones.

## Updating and undoing

- Every push to `main` redeploys staging automatically. Migrations run before the new version starts; if one fails, Railway keeps the previous version running.
- GitHub runs the tests, the typecheck and a Docker build on every push (`.github/workflows/ci.yml`). If CI is red, don't rely on that deploy.
- Bad deploy: **Deployments → the previous one → Redeploy.**
