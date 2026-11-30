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

1. **E-mail provider:** see "Connecting e-mail" below. This unblocks sign-up, password reset and invitations.
2. **Stripe test mode** (BILLING_AND_ADMIN.md): `STRIPE_SECRET_KEY=sk_test_…`, a webhook to `https://YOUR-ADDRESS/api/v1/billing/webhook` and its `STRIPE_WEBHOOK_SECRET`, then link the plan prices in admin → Πλάνα.
3. **Business details** in admin → Ρυθμίσεις → Νομικά.
4. Run the preflight check again, then work through LAUNCH_CHECKLIST.md on real phones.

## Connecting e-mail

**Use the HTTPS API, not SMTP.** Railway blocks outgoing SMTP on its Trial and Hobby plans (only Pro allows it), so an SMTP setup would fail silently there. FreshHome can send through Brevo, Resend or Postmark over HTTPS.

**Chosen: Railway Hobby plan + Brevo over HTTPS** (owner decision, 30/11/2026). Pro is only needed later for more capacity, teammates or support; no code change is needed to upgrade.

**What you need:** for launch, a domain you own (for example `freshhome.gr`) and access to its DNS settings. **No domain yet?** Staging can start with your own e-mail address as the sender; see "Without a domain" below.

1. **Choose a provider.** Brevo is a French (EU) company, which keeps things simple for GDPR; Resend and Postmark also work. All have a free or entry plan; check the current limits.
2. **Verify your domain** with the provider: add the SPF, DKIM and DMARC records it shows to your DNS. Using a subdomain such as `mail.freshhome.gr` is best. Wait until the provider shows the domain as verified (minutes to a few hours).
3. **Create an API key** that can only send. **Brevo:** turn off "Authorised IPs" for the key, because Railway has no fixed IP.
4. In Railway → service → **Variables**, add:
   ```
   MAIL_DRIVER=api
   MAIL_API_PROVIDER=brevo
   MAIL_API_KEY=<your key>
   MAIL_FROM=FreshHome <no-reply@mail.your-domain>
   MAIL_REPLY_TO=<the inbox where you read replies>
   ```
   Railway redeploys. If a value is missing or wrong, the app still starts with e-mail **off**, and the deploy log, the preflight check and `npm run mail:test` name the exact variable to fix.
5. **Send a test** from inside the container:
   ```
   railway ssh
   ```
   ```
   npm run mail:test -- --to=YOUR@EMAIL
   ```
   It says whether the provider accepted the message, and if not, what usually causes that error. Check that it arrives in the inbox, not in spam, in Gmail and on an iPhone.
6. Run `npm run preflight -- --target=staging` again: the e-mail line should now be ✔.
7. Real check: sign up with a second address, open the activation e-mail and tap the button; try "forgot password"; send a family invitation by e-mail.

### Without a domain (staging only)

Brevo can send from a single verified address instead of a domain. This is good enough to test sign-up and invitations with your family, **not for launch**.

1. Create a free account at brevo.com.
2. **Senders, Domains & Dedicated IPs → Senders → Add a sender:** name `FreshHome`, your own address (e.g. your Gmail). Brevo e-mails you a confirmation link; open it.
3. **SMTP & API → API Keys → Generate a new API key.** Copy it once; Brevo shows it only now.
4. **Security → Authorised IPs:** turn the restriction off (Railway has no fixed IP), otherwise every send fails with "unrecognised IP address".
5. In Railway, set the five `MAIL_*` variables from step 4 above, with `MAIL_FROM=FreshHome <your-verified-address>`. `npm run railway:vars` already prints them, commented out.
6. Run `npm run mail:test` as in step 5.

What to expect:
- Some messages may land in **spam** or show "via brevo" / a warning, because the sending server is not your address's own provider (Gmail, Outlook). Brevo may also adjust the sender for free addresses; its dashboard says so if it does.
- Mark the first ones as "not spam" while testing. Yahoo and AOL addresses are the most likely to reject them.
- **Before launch:** buy a domain, verify it in Brevo (SPF, DKIM, DMARC), and change `MAIL_FROM` to `no-reply@…` on that domain. The same domain can later give the app its own address (e.g. `app.freshhome.gr`) instead of `…up.railway.app`. Production refuses to start with a placeholder sender, and LAUNCH_CHECKLIST.md requires a verified domain.

## Updating and undoing

- Every push to `main` redeploys staging automatically. Migrations run before the new version starts; if one fails, Railway keeps the previous version running.
- GitHub runs the tests, the typecheck and a Docker build on every push (`.github/workflows/ci.yml`). If CI is red, don't rely on that deploy.
- Bad deploy: **Deployments → the previous one → Redeploy.**
