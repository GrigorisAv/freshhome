# FreshHome — Production Readiness and Commercial Launch Checklist

✅ done and tested · 🟡 implemented, needs external setup or real-device verification · ⬜ not done.
Nothing here is legal or tax advice. Items marked **(professional)** need an accountant or lawyer.

## Security

- ✅ Argon2id password hashing; timing-safe login; no account enumeration on reset
- ✅ Rotating refresh tokens with reuse detection; browser sessions in an `httpOnly; Secure; SameSite=Strict` cookie scoped to `/api/v1/auth`; anti-CSRF header on cookie endpoints
- ✅ "Remember me" (persistent vs browser-session cookie); session list and revocation endpoints
- ✅ E-mail verification (single-use, 48 hours); checkout requires a verified e-mail
- ✅ TOTP 2FA (AES-256-GCM encrypted secrets, replay protection); **mandatory for admins**, cannot be disabled in production
- ✅ Admin surface hidden from users (404); every admin action audited; protected super admin
- ✅ Server-side authorization on every household route; isolation tests across accounts and households
- ✅ Rate limiting (global and stricter on auth and invitation codes)
- ✅ Zod validation on every input; Prisma parameterized queries; uniform error bodies with no internals
- ✅ Helmet security headers with a Content-Security-Policy, `frame-ancestors 'none'`, and form-action limited to Stripe
- ✅ Stripe webhook signature verification; idempotent and order-tolerant processing; live mode needs a second explicit switch
- ✅ No card data stored; masked payout account only
- 🟡 Restricted Stripe API key with minimal permissions (Dashboard)
- 🟡 Secrets only in Railway variables; `TOTP_ENCRYPTION_KEY` and `JWT_ACCESS_SECRET` backed up offline
- ⬜ Production e-mail provider (until then, verification, reset and invitation e-mails can't be delivered in production)
- ⬜ Dependency audit (`npm audit` currently reports advisories in transitive dev tooling; review before launch)
- ⬜ External penetration test (recommended before scale)

## Privacy and GDPR

- ✅ Data export (`GET /me/export`); account deletion (Stripe subscriptions cancelled first; payment records kept anonymised for accounting)
- ✅ Health-adjacent data (allergies) stored only with explicit consent; withdrawing consent deletes it
- ✅ Separate marketing consent field; billing e-mails are transactional and kept separate
- ✅ No API data stored in the service-worker cache; caches cleared on logout
- ⬜ Privacy policy, Terms, Subscription terms, Cancellation and Refund policy pages **(professional)**
- ⬜ Cookie notice. Only strictly necessary cookies are used today (the session cookie), so a consent banner isn't needed unless analytics or marketing cookies are added **(professional to confirm)**
- ⬜ Records of processing, DPA with Stripe, Railway and the e-mail provider; data retention schedule **(professional)**

## Tax, invoicing and Greek obligations — **(professional)**

- ⬜ VAT treatment of B2C digital services in the EU (OSS registration if selling to other EU countries; Greek VAT 24% domestically). Decide whether prices stay VAT-inclusive at €2.99/€4.99 and configure Stripe Tax or manual tax rates accordingly
- ⬜ **Greek invoicing and myDATA (AADE):** Stripe receipts and invoices are **not** automatically valid Greek tax documents. Choose a certified e-invoicing provider or ERP that transmits to myDATA. FreshHome stores every paid invoice (`PaymentRecord`) and can feed an integration (planned `InvoicingProvider` adapter)
- ⬜ Consumer law: clear pre-contract information, 14-day withdrawal right for digital services (and the consent/waiver wording when the service starts immediately), easy cancellation, trial-to-paid disclosures (the app shows the trial start and end, first charge date and amount, renewal terms and how to cancel, with explicit unticked consent)
- ⬜ Business registration or activity code for selling subscriptions

## Payments (Stripe test mode)

- ✅ Automated: trial → active, duplicate events, out-of-order events, past-due grace → restricted, refunds, MRR excludes trials and complimentary, live events ignored in test mode, invalid signatures rejected, members inherit Family without billing details
- 🟡 Manual in Stripe test mode: Personal monthly/annual, Family monthly/annual checkout, trial cancellation, conversion with test clocks, renewal, failed renewal, upgrade, downgrade, interval change in the Portal, Apple Pay (iPhone Safari), Google Pay (Android Chrome), card fallback
- ⬜ Live-mode activation (needs your approval)

## Platform testing (real devices — not possible in the build environment)

| Platform | Browser | Installed PWA | Status |
|---|---|---|---|
| iPhone | Safari | Add to Home Screen | 🟡 to test |
| iPad | Safari | Add to Home Screen | 🟡 to test |
| Android (Pixel/Samsung) | Chrome, Samsung Internet | Install prompt | 🟡 to test |
| Windows | Chrome, Edge, Firefox | Chrome/Edge install | 🟡 to test |
| macOS | Safari, Chrome | Safari "Add to Dock" | 🟡 to test |

Check on each: sign-in survives a restart, safe areas, the update prompt after a deploy, offline app shell, install guidance, and Checkout wallet buttons.

## Commercial launch

- ⬜ Landing page, pricing page, FAQ, contact, legal pages (public marketing site)
- ⬜ Support e-mail and response process; status page or uptime monitor
- ⬜ Remaining product features in IMPLEMENTATION_PROGRESS.md (lists, supermarket mode, budgets, meal planner, nutrition)
- ⬜ Staging sign-off with the full manual matrix → production deploy → one real purchase and refund → announce

## Reminders and Web Push (manual checks)

- [ ] VAPID keys set in staging and production (different pairs); `WEB_PUSH_SUBJECT` is a real support address.
- [ ] Chrome/Edge (desktop and Android): enable, send a test notification, tap it to open the app on the right screen.
- [ ] Firefox: the same.
- [ ] iPhone (iOS 16.4+): install to the Home Screen, enable, test; in Safari (not installed) the screen explains the install requirement.
- [ ] Block notifications in the browser and confirm the screen explains how to allow them.
- [ ] Sign out and confirm the device stops receiving the account's reminders.
- [ ] Stripe test-mode trial: 7/3/1-day reminders arrive once each, with the correct price; none after cancelling.

## Offline (manual checks)

- [ ] Installed PWA on a phone: open the list once, switch to airplane mode, close and reopen the app. It opens with the list.
- [ ] In airplane mode: add, tick and untick items, use one from the pantry, do "Τέλος αγορών". The pill counts the waiting changes.
- [ ] Turn the network back on: everything syncs once (check on a second device), and the pill disappears.
- [ ] Two devices: both offline edit the same item differently; after reconnecting, one change wins and the other device shows the conflict message.
- [ ] Sign out with changes waiting: the warning appears; after signing out, nothing of the account is left in the browser storage.

## Barcode scanning and nutrition (manual checks)

- [ ] `OFF_USER_AGENT` set to "FreshHome/<version> (<support e-mail>)" in staging and production.
- [ ] Chrome on Android: camera scanning reads EAN-13 and EAN-8 products and opens the product page.
- [ ] Safari on iPhone: the scanner explains the limitation and typed entry works.
- [ ] Allergen watch: consent is required, matches are flagged, and "delete" removes the data (check the GDPR export).
- [ ] Open Food Facts attribution (ODbL) is visible on product pages and the Διατροφή tab.

## E-mail (manual checks)

- [ ] Domain bought; staging's temporary single-sender address replaced by `no-reply@` on it.
- [ ] Provider chosen (Brevo), DPA signed, sending domain verified (SPF, DKIM, DMARC pass; check with the provider's tool or mail-tester.com).
- [ ] On Railway: `MAIL_DRIVER=api` (SMTP is blocked on Trial/Hobby); `npm run mail:test -- --to=…` in `railway ssh` succeeds and the message lands in the inbox.
- [ ] Staging: sign up, forgot password, an e-mail invitation and an admin-created account each deliver to Gmail, Outlook and an iPhone Mail account, in Greek and English, not in spam.
- [ ] The buttons and the plain-text link open the right screen on phone and desktop.
- [ ] Reply-to reaches your support inbox.
- [ ] Production variables set; the API starts (the configuration checks pass).

## Legal (manual checks)

- [ ] A lawyer has reviewed the Terms, Privacy policy and storage notice (`apps/mobile/src/legal/content.el.ts`), especially: right of withdrawal wording for subscriptions with a free trial, liability, minimum age, invoicing (myDATA) and VAT/OSS for sales outside Greece.
- [ ] Business details filled in under admin → Ρυθμίσεις → Νομικά (no "—" left on the pages).
- [ ] Data processing agreements in place with Railway, Stripe and the e-mail provider; hosting region confirmed.
- [ ] Record of processing activities (GDPR Art. 30) prepared, including allergen data (Art. 9) with consent.
- [ ] Changing a text later: edit it, bump its date in `LEGAL_VERSIONS` (packages/shared), deploy. Signed-in users are asked to accept the new Terms.
