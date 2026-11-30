# Testing FreshHome on your phones (free, with GitHub Codespaces)

GitHub stores the code; a **Codespace** is a free cloud machine from GitHub that runs it. You get an `https://…app.github.dev` address that works on any phone, so you can install the app, scan barcodes with the camera and receive notifications. No card and no hosting costs: personal GitHub accounts include a monthly free allowance (about 60 hours on the 2-core machine used here). Stop the codespace when you are not testing so the hours last.

Nothing here is real yet: **no payments, no real e-mails**, test-only secrets. Your data lives inside the codespace and is deleted with it.

## 1. Start it

1. On GitHub, open the repository → green **Code** button → **Codespaces** → **Create codespace on main**.
2. Wait for it to finish setting up (it installs dependencies the first time; a few minutes).
3. The app starts by itself. If it does not, run this in the terminal at the bottom:

   ```
   npm run phone-test
   ```

   The first run builds the app (a few minutes). When it is ready it prints **Open on your phones: https://…app.github.dev**.
4. Port 3000 is made public automatically so phones can open it without signing in to GitHub. If it says it could not, open the **PORTS** tab → right-click **3000** → **Port Visibility → Public**.

Stop with **Ctrl+C** and wait for `stopped`. Next time, just `npm run phone-test` again.

**To get the newest version:** Ctrl+C, wait for `stopped`, then `git pull` and `npm run phone-test`. It rebuilds by itself (a few minutes) and keeps your data. (`npm run phone-test -- --rebuild` is only for code you changed inside the codespace.)

## 2. Your admin account (once)

Payments are off, so new accounts get access through you:

1. While the app runs, open a second terminal (+ in the terminal panel) and run `npm run phone-test -- --admin=you@example.com` (use your own address; nothing is e-mailed). It prints a one-time link. Open it on your phone, set a password, then follow the app's prompt to set up two-step verification with an authenticator app.
   Already signed up in the app? Use that same address: your account becomes the admin and keeps its password. **Only do this for an account you created yourself.** Addresses are not checked in this test version, so whoever registered an address first owns that account.
2. Your account has the Family plan for free, so create your household in the app.

## 3. Inviting testers (family members)

- In the app: **Περισσότερα → Οικογένεια → invite**, and share the code. Members need no plan of their own.
- Sign-up needs **no activation** here, because no e-mail provider is connected. Anyone who has your link can create an account with any address, so use test data only and stop the codespace when you are done. Forgotten passwords: the reset link appears in the codespace terminal as **📧 LINK**. The real version will require activation (the server refuses to start in staging or production with it skipped).
- To give someone their own free plan instead: admin → users → complimentary access.

## 4. Install on the phones

- **Android (Chrome):** open the link → menu → **Install app**. Camera barcode scanning works.
- **iPhone (Safari):** open the link → Share → **Add to Home Screen**. Notifications work only from the installed app (iOS 16.4+). Camera barcode scanning is not supported by Safari; type the barcode number instead.

## What to try

Use `docs/LAUNCH_CHECKLIST.md` as the checklist: offline shopping (airplane mode), checkout to the pantry, expiry reminders and notifications, barcode lookups, the family switch, and the legal pages.

## Later: Railway

When testing is done, the same code deploys to Railway (DEPLOYMENT.md). See docs/RAILWAY_STAGING.md; its preflight check (`npm run preflight -- --target=staging` inside `railway ssh`) shows to see what is still missing (e-mail provider, Stripe test keys, business details).
