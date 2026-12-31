# FreshHome — Implementation Progress

_Last updated: 30/11/2026. The SaaS/PWA requirements (see SAAS_PLAN.md) override the earlier iOS/App Store plan._

## Latest round: supermarket price comparison ✅ (waiting for real price data)

- **Owner request:** see which supermarket is cheapest for the whole list, with similar products suggested when a store doesn't have an item. Details: docs/PRICE_COMPARISON.md.
- **Data:** the owner chose to ask Data for Greece (weekly dataset built from PosoKanei.gov.gr). The request e-mail was drafted in the owner's Gmail on 31/12/2026. Until their file arrives, no real prices are loaded.
- **Built (works with any CSV of the same shape):**
  - Tables `PriceChain`, `PriceProduct`, `PriceQuote`, `PriceImport` (migration `20261231120000_price_comparison`, additive).
  - Import from the **admin panel** (Τιμές σούπερ μάρκετ: upload a CSV in the browser; audited) or from a terminal (`npm run prices:import`). It accepts Greek or English column names, `,` or `;`, and `1,59` or `1.59`. Bad rows are reported. The newest price wins, and an older file never overwrites it.
  - Matching in `packages/shared/src/prices.ts`: Greek-aware words, plurals and sizes; barcode → exact; otherwise the best name match sold by the most chains; substitutes from the same aisle with a similar name and size; median estimates for missing items; chains missing more than half the items are not ranked.
  - `GET /lists/:listId/price-comparison` (household readers only).
  - PWA: a «Πού βγαίνει φθηνότερα;» card on the list. The comparison screen shows the cheapest chain and the saving, ranked chains with exact/similar/missing counts, the lines on tap with badges, items not found, and the source and date.
- **Tests:** 10 unit tests (shared) and 6 API tests: import, newest-price rule, comparison, access, and admin upload (others get 404). In total 123 API + 93 shared pass; typecheck clean.
- **Verified in the browser** with the invented sample file (local only): Lidl cheapest at 10,38 € with a feta substitute, «Ταχίνι» not found, and the admin upload with skipped-row reporting.

## Earlier round: private app, no subscriptions (owner decision) ✅

- **Owner decision (31/12/2026):** FreshHome is a personal or family app. No subscription plans, no payments. Sign-up is invite-only.
- **`BILLING_ENABLED`** (default `false`), with `FREE_MEMBER_LIMIT` (default 10). With billing off:
  - everyone has full access (`source: FREE`, the Family tier, a household of up to 10);
  - every payment endpoint (checkout, portal, invoices, downgrade preview, webhook) answers 404, `/billing/plans` is empty, and `/billing/status` and `/app/config` report `billingEnabled: false`.
- The Stripe code is kept but switched off, so billing can come back with `BILLING_ENABLED=true`.
- **Invite-only by default:** when the administrator has not chosen, registration is closed for a private app. Only people with a pending e-mail invitation can sign up. The administrator can still open it (admin → Ρυθμίσεις). The admin toggle now shows the server's effective value.
- **PWA:** no Subscription row in Περισσότερα; `/billing` redirects home; admin has no Plans or Finance sections and no payments badge; the overview shows only users; the trial note is gone from reminder settings.
- **Tests:** `test/private-mode.spec.ts` (4 tests): config, a stranger is refused while an e-mail invitee can sign up, both get full access, every payment endpoint returns 404, and the admin can reopen sign-up. The other suites run with `BILLING_ENABLED=true`. In total 117 API + 83 shared pass; typecheck clean.
- **Verified in the browser** (iPhone 13 size): Περισσότερα, the /billing redirect, the admin overview and the Family screen ("1 από 10 θέσεις").
- **Still to do:** the Terms of use still describe subscriptions, trials and the right of withdrawal for paid plans. Simplify them before anyone outside the family uses the app (lawyer review).
- **Price comparison (requested, pending a data source):** PosoKanei.gov.gr (which replaced e-katanalotis, all chains since 09/2026) refuses automated requests. Data for Greece republishes it weekly but only on request. Waiting for the owner to choose the data route.

## Earlier round: transitions and quick-add, second pass (owner feedback on a real iPhone) ✅

- **Owner's recording:** on each tab change the new screen flashed in from transparent (a blank frame, very visible in dark mode); the floating + still covered cards while scrolling; "Προσθήκη αγοράς" ran off the right edge of Οικονομικά.
- **Tabs:** the tab navigator's own `shift` transition (fade on wide screens): the old and new screens cross-fade and shift slightly toward the tab tapped, so both move together with no blank frame. The per-screen focus animation was removed from tab screens.
- **Pages opened on top** (a list, pantry, settings…): slide in 24pt from the right over 240ms, starting at 35% opacity (no flash). Off with reduced motion.
- **Quick-add:** no longer floating. A 48pt round + button sits in the Home header next to the greeting, where it can never cover content. It was removed from Λίστες, where the list cards already open the list.
- **Header actions wrap:** when a title and its action button don't fit on one line, the button moves under the title (`Screen` header uses flex-wrap). This fixes "Προσθήκη αγοράς" and any other long label.
- **Verified** in the browser in dark mode at iPhone 13 size: Home header with +; Οικονομικά button inside the screen; frame captures of a tab change (cross-fade, no blank frame) and of opening a list (slide-in). Mobile typecheck clean.

## Earlier round: new icon, page transitions, quick-add button fix ✅

- **New app icon (owner's choice "A"):** a white house with a green leaf inside, on the green gradient. One set of shapes drives every icon (`apps/mobile/scripts/generate-icons.mjs`: 192/512, maskable, iPhone touch icon, favicon, and a one-colour notification badge with the leaf cut out) and the in-app logo (`src/components/ui/BrandMark.tsx`: welcome screen, desktop sidebar, admin sidebar). Installed PWAs pick up the new icon when the browser refreshes the manifest; iPhones may need the app re-added to the Home Screen.
- **Page transitions:** every screen fades in and rises 12pt over 260ms whenever it comes into view, including when a tab is selected again (`Screen.tsx`, Reanimated). Switched off when the device asks for reduced motion.
- **Quick-add (+) button covered the last card** on Home and Λίστες: it was placed 84pt above the tab bar (a value meant for overlays drawn over the whole window), but the tab screen already ends at the tab bar. Now 16pt above the tab bar, and screens with the button (`fabInset`) keep enough bottom space that nothing ends up under it.
- **Verified in the browser** (iPhone 13 size, Greek): Home scrolled to the end shows the last card fully clear of the button; repeat tab switches show the fade-and-rise; the welcome screen shows the new mark; all generated icon sizes checked. Mobile typecheck clean.

## Earlier round: a broken e-mail setting no longer takes staging offline ✅

- **What happened on staging:** `MAIL_DRIVER=api` was set but `MAIL_API_KEY` reached the app empty. The startup check refused to boot, so the whole app went offline over an e-mail setting.
- **Now:** a missing or wrong `MAIL_API_PROVIDER` or `MAIL_API_KEY` turns e-mail **off** and the app keeps running. The reason, naming the exact variable, is logged at startup, shown by preflight (blocking) and by `npm run mail:test`. Pasted values are cleaned (spaces, quotes, trailing newline, `Brevo` → `brevo`). A Brevo SMTP key (`xsmtpsib-`) is recognised and explained. Key values are never echoed.
- **Verified:** the Railway image was run with `MAIL_DRIVER=api` and an empty key: health 200, the app listening, and the log, preflight and mail:test each named `MAIL_API_KEY`. 113 API + 83 shared tests pass; typecheck clean.

## Earlier round: e-mail over HTTPS for Railway staging ✅

- **Finding:** Railway blocks outbound SMTP on its Trial and Hobby plans (only Pro allows it; Railway recommends HTTPS e-mail APIs). The existing SMTP driver would therefore send nothing on staging.
- **New driver `MAIL_DRIVER=api`** (`apps/api/src/mail/http-providers.ts`) with `MAIL_API_PROVIDER=brevo|resend|postmark` and `MAIL_API_KEY`. It uses the same branded template, plain-text part, reply-to, single retry and masked logging as SMTP. Errors carry the provider's status and text, never the key. Startup refuses `api` without a provider and key, and production refuses a placeholder sender, as with SMTP.
- **`npm run mail:test -- --to=…`** (run in `railway ssh`): sends a branded test e-mail with the configured provider and explains the usual errors (wrong key, unverified domain, Brevo IP restriction, rate limit, blocked SMTP port).
- **Preflight** accepts `api`, warns when `MAIL_REPLY_TO` is missing, and warns that SMTP is blocked on Railway Hobby.
- **Docs:** RAILWAY_STAGING.md "Connecting e-mail" (step by step, a domain you own is required), the DEPLOYMENT.md e-mail section, `.env.example`, LAUNCH_CHECKLIST.md.
- **Tests:** 5 new (`test/mail-api.spec.ts`): request shapes for all three providers, error handling without leaking the key, hints, configuration checks.
- **Not verified against the live providers:** this sandbox cannot reach them. The request formats follow each provider's documented API (Brevo's reference page could not be opened here). `npm run mail:test` is the first real check once you have a key.
- **Owner decisions:** Railway **Hobby** plan (SMTP blocked, so e-mail goes over HTTPS) and provider **Brevo**. No domain yet, so staging starts with a single verified sender address (RAILWAY_STAGING.md → Without a domain). A domain is needed before launch.

## Earlier round: Railway staging preparation ✅

- **Guide:** docs/RAILWAY_STAGING.md, step by step for the owner. Staging follows `main` until production exists and uses Railway's free `…up.railway.app` address.
- **Image verified:** the Railway Docker image was built and run against PostgreSQL 16. All 7 migrations applied, `/health` and `/health/ready` returned 200, the PWA and API were served from one origin, `admin:provision` printed the link, and push keys loaded. Preflight (staging): everything passes except e-mail (blocking until a provider is chosen); Stripe, business details and admin 2FA are to review. In the sandbox only, the `apt-get` step was skipped because Debian mirrors are blocked there. Not yet run on Railway itself.
- **Fixed:** the docs said `railway run … npm run admin:provision -w @freshhome/api`. Inside the container there is no workspace root, so `-w` fails, and `railway run` executes on your own computer, which cannot reach Railway's private database. Now: `railway ssh`, then `npm run admin:provision` / `npm run preflight -- --target=staging`.
- **`npm run railway:vars`** prints a paste-ready Raw Editor block with new secrets (JWT, 2FA key, VAPID push keys generated with Node's crypto) for staging or production. Nothing is written or sent.
- **CI:** `.github/workflows/ci.yml` runs the tests, the typecheck and a Docker build on every push and PR.
- **Typecheck fix:** `packages/shared/src/outbox.test.ts` used `structuredClone`, which that package's TypeScript settings do not declare, so `npm run typecheck` failed. Replaced with a JSON clone. Now 106 API + 83 shared tests pass and the typecheck is clean.

## Earlier round: GitHub + free phone testing (launch prep, part 1) ✅

- **Owner decision:** test on real phones for free first; Railway, Stripe and the e-mail provider later.
- **Project moved** to a permanent folder (Desktopreshhome-app). The temporary session folder is gone from the workflow.
- **Git:** repository on GitHub (GrigorisAv/freshhome), branch main. Commits use the GitHub noreply address (repository-level config). `.gitattributes` keeps LF line endings (the app runs on Linux). Before the first commit, a dry run and secret scan confirmed no .env, databases, test keys or backups are included.
- **Free phone testing with GitHub Codespaces:** `.devcontainer/devcontainer.json` (Node 24, GitHub CLI, port 3000) and `npm run phone-test`:
  - builds if needed and generates test-only secrets once (`.phone-test/`, ignored);
  - runs the database and the API with the PWA on the codespace https URL, with Secure cookies;
  - makes port 3000 public for phones; e-mail links are printed as 📧 LINK; payments are off;
  - `-- --admin=email` creates the super admin with the same settings; Ctrl+C shuts the database down cleanly.
  - Guide: docs/PHONE_TESTING.md. Verified locally (app started, health 200, admin link printed); **not yet run inside a real codespace or on phones**.
- **Readiness check for later (Railway):** `npm run preflight -w @freshhome/api -- --target=staging|production`, covering environment (https URL, secrets, Stripe test/live, webhook, SMTP, push, Open Food Facts user agent) and database (migrations, super admin 2FA, business details, Stripe price links). It never prints secret values; 4 unit tests.
- **Note:** the repository is **public** by the owner's decision. Never commit passwords (test ones included), keys or customer data. The first two commits contain the password of a local test account, since removed from the docs; never reuse it.

## Earlier round: in-app legal texts and recorded acceptance ✅

- **The texts are drafts and must be reviewed by a lawyer before launch.** I wrote them from how the app actually works, and they are not legal advice.
- **Texts** (`apps/mobile/src/legal/content.el.ts`, with an English translation in which the Greek prevails):
  - **Terms of use**, 14 sections: operator, service and its limits (aids only; never medical advice or allergen guarantees), age 15+, households, subscriptions/trial/auto-renewal/cancellation/grace/price changes, the 14-day right of withdrawal, plan changes, acceptable use, Open Food Facts (ODbL), availability, liability (consumer rights untouched), termination, changes, Greek law and consumer bodies.
  - **Privacy policy**, 11 sections, matching the real data flows: what is stored (no IP addresses in our database), legal bases (contract, legal obligation, legitimate interests, Art. 9 consent for allergens), recipients (household members, Railway, Stripe, the e-mail provider, browser push services, Open Food Facts receiving only barcodes), transfers, retention (immediate deletion, backups, payment records), rights including the Hellenic DPA, security, children, no automated decisions.
  - **Device storage notice**: one essential sign-in cookie, local storage for profile, preferences and offline data (cleared on sign-out), and service-worker app files. No analytics or advertising cookies, so no consent banner.
- **Business details are never invented:**
  - Business name, address, VAT/GEMI numbers, contact, DPO, hosting region, e-mail provider and backup retention are entered by the admin under Ρυθμίσεις → Νομικά and fill the texts.
  - Empty fields show "—", and the admin screen lists which required ones are missing.
  - `GET /app/legal` is public, because the pages must be readable before sign-up.
- **Recorded acceptance:**
  - Sign-up requires an explicit, unticked checkbox, with links to both documents; the server refuses sign-up without `acceptTerms: true`.
  - The accepted Terms and Privacy versions and the time are stored on the user (migration `20261203090000_legal_acceptance`).
  - When `LEGAL_VERSIONS` (shared) is bumped, or for accounts that never accepted (e.g. created by an admin), the app shows "Οι όροι ενημερώθηκαν" before anything else. `POST /me/legal/accept` only accepts the currently published versions.
- **UI:**
  - Περισσότερα → Νομικά (three pages).
  - A Terms link under the recurring-payment consent on the subscription screen.
  - **Removed an inaccurate claim**: the old in-app privacy blurb said date photos are "processed on your device", but photo date reading does not exist in the PWA.
- **Tests:**
  - 3 API tests (`test/legal.spec.ts`): sign-up refuses a missing or false acceptance and records versions; only current versions can be accepted; operator details are public and missing ones reported.
  - 1 shared test.
  - Existing tests updated to send `acceptTerms`.
  - The full suite: **99 API + 83 shared, all passing**; typecheck clean.
- **Verified in the browser:**
  - Sign-up shows the unticked checkbox and links; the Terms page is readable while signed out, with "—" for missing business details.
  - Submitting without ticking shows the error. Ticking creates the account; the branded verification e-mail (dev log) verified it.
  - Simulating an older accepted version led to the "terms updated" screen, where the button stays disabled until agreeing. Accepting recorded the new versions and time, then continued to plan selection, which shows the Terms link.
- **Dev database incident:**
  - The local PGlite database failed to start after an abrupt stop ("PGlite failed to initialize").
  - The damaged folder was **kept**, not deleted: `apps/api/.pglite-broken-20261129-2152` (now ignored by Git). A fresh dev database was created.
  - The earlier dev accounts and test data are therefore not in the current dev database. See DEVELOPMENT_SETUP.md → Dev database.

## Earlier round: production e-mail provider (SMTP) ✅

- **Scope decision (owner):** no website, landing or legal web pages. The next step after this was the e-mail provider. (Legal texts may still be needed inside the app before launch; see below.)
- **Delivery** (`apps/api/src/mail/`):
  - `MAIL_DRIVER=smtp` works with any provider (Brevo, Postmark, Amazon SES, Mailgun, Resend…) via nodemailer, with TLS required (465 implicit, otherwise STARTTLS mandatory) and timeouts.
  - Optional `MAIL_REPLY_TO`.
  - One retry on failure. Failures are logged with the recipient masked; bodies (one-time links) are never logged. A failure never breaks the request.
  - Startup checks: SMTP needs host, user and password; production refuses a placeholder `MAIL_FROM`.
  - No provider account was created; the owner chooses one.
- **Branded template** (`template.ts`):
  - Inline-styled HTML (works in Gmail, Outlook, Apple Mail) plus plain text.
  - One clear button, with the same link repeated as text.
  - A note line (validity), and a footer saying why the e-mail was sent.
  - Every user-supplied value is HTML-escaped.
  - All four e-mails use it, in Greek and English: e-mail verification, password reset, household invitation and admin-created account activation.
- **Tests:** 6 API tests (`test/mail.spec.ts`, fake SMTP transport):
  - the verification e-mail has the link in both HTML and text, plus sender and reply-to;
  - a malicious display name is escaped;
  - a failing provider is retried once and `/auth/forgot-password` still answers 202;
  - template attribute escaping;
  - the configuration checks.
  - The full suite: **96 API + 82 shared, all passing**; typecheck clean.
- **Not verified:** real delivery and spam placement (needs a provider account and DNS); appearance in real mail clients. Both are on LAUNCH_CHECKLIST.md.
- **Setup:** DEPLOYMENT.md → E-mail (provider, SPF/DKIM/DMARC, Railway variables); `.env.example`.
- This step was started in a side session and finished and tested here.

## Earlier round: guided Family → Personal downgrade ✅

- **Bug found and fixed (security/billing):** the household access check only asked whether the owner had *any* active plan. A Family owner who switched to Personal therefore kept sharing the household with every member for the price of Personal. Now non-owner members need the owner to be on Family, otherwise `402 FAMILY_ACCESS_PAUSED`. The realtime channel follows the same rule: paused members are removed from the household room at once and are not re-joined on reconnect.
- **Paused, not removed** (`apps/api/src/billing/family-access.service.ts`): when the owner loses Family, that is, a downgrade to Personal, a cancelled or ended subscription, or a complimentary grant changed or revoked by an admin:
  - Memberships and all household data are kept.
  - Pending invitations are cancelled.
  - Every member gets an inbox/push notification explaining why.
  - An activity entry is recorded.
  - If Family comes back, access is restored automatically and members are told.
  - It runs only on real transitions (owner entitlement before vs after), so repeated or out-of-order Stripe events never notify twice.
- **Members:** `GET /billing/entitlement` now lists `pausedHouseholds`. The subscription screen shows a card per paused household: what happened, that nothing was deleted, that access returns automatically, plus "start your own plan" and "leave the household" (with confirmation).
- **Owners:**
  - `GET /billing/downgrade-preview` (owner only) lists what changes before anything happens: who is paused, how many invitations are cancelled, what stays the same, and when it applies.
  - The subscription screen has "Αλλαγή σε Personal" (owners with a Family subscription or complimentary access). The guided screen requires "Κατάλαβα", then opens Stripe directly on the plan change (`flow_data: subscription_update`), where Stripe shows timing and proration before the owner confirms.
  - Complimentary owners are pointed to support.
  - The family screen warns an owner on Personal that members are paused.
- **Tests:** 3 new webhook tests in `test/saas.spec.ts`: the preview (owner-only, changes nothing); downgrade pauses the member while the owner keeps access, the membership is kept, the invitation cancelled, exactly one notification, re-sent events don't notify again, and back to Family restores access with one notification; cancellation notifies members. The full suite: **90 API + 82 shared, all passing**; typecheck clean.
- **Verified in the browser:** subscription screen → "Αλλαγή σε Personal" → guided screen listing Γιώργος as affected and 1 invitation to cancel, plus what is kept and the timing. The dev account is the super admin, so it showed the "contact support" path; the button is now hidden for super admins.
- **Not verified:**
  - The Stripe plan-switch page itself: it needs real Stripe test keys and the Customer Portal configured to allow switching between the FreshHome prices (BILLING_AND_ADMIN.md).
  - A complimentary grant simply reaching its expiry date has no event, so members are paused correctly but get no notification. A daily check could add that.

## Earlier round: nutrition and barcode scanning, the Διατροφή tab ✅

- **Scope decision (owner):** no meal planner and no recipes. Their «Σύντομα» rows were removed from Περισσότερα. The unused `Recipe`/`MealPlanEntry` tables from the original schema stay untouched; nothing uses them.
- **Migration `20261202090000_nutrition`** (additive):
  - Published nutrition fields on `Product`: nutrition per 100 g/ml, Nutri-Score, NOVA, allergens, traces, ingredients, source dates.
  - A `BarcodeMiss` table, so unknown barcodes aren't asked again for a week.
- **Open Food Facts lookups** (`apps/api/src/nutrition/`):
  - Always via our server. Only the barcode is sent, with an identifying User-Agent (`OFF_USER_AGENT`); the device never contacts a third party.
  - Data is cached for 30 days; if the service is down, cached data is still served, otherwise a clear 503 `LOOKUP_UNAVAILABLE`.
  - Barcodes are check-digit-validated (shared `normalizeBarcode`), so a misread never becomes a different product.
- **Nothing invented:**
  - Values are shown exactly as published, and missing values stay "—".
  - Allergens are limited to the 14 EU-regulated ones; other tags such as "contains naturally occurring sugars" are dropped.
  - An empty list is explicitly **not** "free from", every product page tells you to check the label, and the ODbL source is shown.
- **Household naming:** `POST /households/:id/barcodes` remembers what a barcode is called at home. Next time the scan shows that name and the amount at home. Products Open Food Facts doesn't know can still be named; these names are private to the household.
- **Allergen watch** (health data, GDPR Art. 9):
  - Stored only with explicit consent and visible only to that user.
  - Withdrawing consent deletes it (tested).
  - Matches show as "Προσοχή: περιέχει γάλα" / "Μπορεί να περιέχει ίχνη", always as an aid, not a guarantee.
- **PWA:**
  - Διατροφή tab: scan card with typed entry, an "at home" overview with Nutri-Score and allergen flags, and a count of items with no data. Allergen watch with a consent switch and one-tap deletion.
  - `/scan`: camera via the browser's BarcodeDetector. The video stays on the device; only check-digit-valid codes are accepted. Where the browser can't read barcodes (e.g. Safari on iPhone), it says so and offers typing the number.
  - `/product/[code]`: name, brand, photo, Nutri-Score in its official colours, NOVA with an explanation, allergens and traces in Greek, the nutrition table, ingredients and the source, plus "Στη λίστα", "Στο σπίτι" (opens the pantry form pre-filled) and "Το λέμε αλλιώς".
  - Περισσότερα → Σάρωση barcode.
- **Tests:** 5 API tests (`test/nutrition.spec.ts`, with a fake Open Food Facts; no network in tests) and 2 shared barcode tests. The full suite: **87 API + 82 shared, all passing**; typecheck clean.
- **Verified in the browser against the real Open Food Facts:**
  - Typed 5201054017524 → Fage Total 950 g with photo, Nutri-Score A, NOVA 1 and the nutrition table.
  - With "milk" in the allergen watch, the red "Προσοχή: περιέχει γάλα" banner showed.
  - "Το λέμε αλλιώς" → "Γιαούρτι Φάγε" was remembered; "Στη λίστα" added it; "Στο σπίτι" opened the pantry form pre-filled with the fridge suggested.
  - The scanner fallback message appeared in this browser.
  - Found and fixed on the way: a non-allergen Open Food Facts tag was shown as a trace.
- **Not verified:** camera scanning on real devices (the preview browser has no BarcodeDetector). Needs Chrome on Android; on iPhone only typed entry works for now.
- **Possible follow-up:** a JavaScript barcode decoder for iPhone camera scanning (adds bundle size).
- **Setup:** set `OFF_USER_AGENT` to "FreshHome/<version> (<support e-mail>)" in staging and production, as Open Food Facts asks.

## Earlier round: offline outbox for lists, pantry and checkout ✅

- **Engine** (`packages/shared/src/outbox.ts`, no React/HTTP dependencies):
  - An ordered, persisted queue: every change is stored **before** it is sent and sent strictly in order, one at a time.
  - A network failure parks the queue; a definite refusal drops that one change and the rest continue. It gives up after 30 temporary failures so nothing blocks forever.
  - `rebasePatch` resolves version conflicts field by field: your change applies only where the server still has the value you started from. Someone else's different change is never overwritten, and it is reported to you.
- **What works offline** (`apps/mobile/src/lib/offline.ts`):
  - adding list items, ticking and editing them (including undo)
  - "used" and "thrown away" in the pantry
  - **"Τέλος αγορών" (checkout)**
  - All of these rely on server idempotency that already existed: client item ids, pantry operation ids, the checkout key, and version checks returning the current item.
  - Online-only, with the normal "no connection" error: pantry adds and date edits, budgets and settings.
- **Sync** starts by itself when the connection returns, when the app comes back to the foreground, every 20 s while changes wait, and at start-up (so changes saved before closing the app are sent on next open). After a delayed sync the affected screens refresh; anything that could not be applied gets a toast naming the item.
- **Cache:**
  - The last profile, lists, list items, pantry and suggestions are kept on the device (debounced snapshot, about 7 KB in the dev data), so the app can open with them in the supermarket.
  - The snapshot is tied to the signed-in user, ignored after 7 days, and never includes billing, admin or security data.
- **Privacy:** signing out deletes the queue and the cache. If changes have not synced, sign-out asks first ("N αλλαγές … θα χαθούν").
- **UI:** a small status pill (bottom-left, clear of the quick-add button) shows "Χωρίς σύνδεση…", the number of waiting changes, "Συγχρονισμός…", or a "Συγχρονισμός τώρα" button. An offline checkout shows "Αποθηκεύτηκε στη συσκευή" and removes the bought items from the list straight away.
- **Also:**
  - TanStack mutations no longer pause offline (`networkMode: 'always'`); the outbox decides.
  - `ApiError` now carries the response body, so the client can use the server's current item from a 409.
  - The QueryClient moved to `lib/queryClient.ts`.
  - Online edits also benefit: two people changing different fields of the same item no longer conflict.
- **Tests:** 11 shared outbox and rebase tests, and 4 API "offline replay" tests (`test/offline.spec.ts`). The full suite: **82 API + 80 shared, all passing**; typecheck clean.
- **Verified in the browser** (production PWA; offline simulated by failing every API request at the network level and firing the browser's offline/online events):
  - Offline: added "Μπανάνες" and ticked it. The UI updated straight away, the pill showed 2 changes waiting, and both were stored in the queue.
  - **Reloaded the app** (network back): the stored queue was sent by itself; the database has the item once, purchased (version 2).
  - Offline tick, then reconnect without reloading: synced, pill gone.
  - **Offline "Τέλος αγορών"**: the "saved on the device" screen appeared; on reconnect exactly one shopping session with both items was created, and both went into the pantry.
- **Not verified:**
  - Opening the app from a cold start with no network: that needs the service worker, which the embedded preview browser rejects. Check it on a real phone in airplane mode (LAUNCH_CHECKLIST.md).
  - The conflict toast with two real devices (the logic is covered by unit and API tests).

## Earlier round: reminders + web push (phase 9, notifications) ✅

- **Migration `20261201090000_reminders_push`** (additive):
  - `PushSubscription` table
  - `NotificationKind.TRIAL_REMINDER`
  - `NotificationJob.householdId` made nullable (trial reminders belong to a user)
- **Scheduler** (`apps/api/src/notifications/reminder.service.ts`):
  - Runs inside the API every `REMINDER_TICK_SECONDS` (default 300). It is off in tests, which drive `tick(now)` explicitly.
  - Every reminder is first claimed through the unique `NotificationJob.dedupeKey`, so nothing is sent twice across ticks, restarts or several Railway instances.
- **Daily expiry digest:**
  - One message per member per day, at their chosen time, in the household timezone.
  - It lists items on their chosen days before expiry (default 7/3/1/0), items that expired yesterday (once), and optionally the count of items running low.
  - Nothing is sent when nothing is due.
  - Households without an active plan get no reminders, because the digest goes through the normal access checks.
- **Trial reminders:**
  - Sent 7, 3 and 1 days before the first charge, each once, with the real plan price and interval and how to cancel.
  - A late start sends only the nearest reminder; superseded ones are never sent late.
  - None when the trial is already set to cancel.
  - Stripe's `trial_will_end` inbox note and the 3-day reminder no longer duplicate each other.
- **Quiet hours** (default 22:00–08:00, wrap-around tested) defer digests and trial reminders until the quiet hours end.
- **Delivery** (`NotifierService`): always to the in-app inbox (with a deep link), and as Web Push to every browser the user enabled.
  - Push is only active when `WEB_PUSH_PUBLIC_KEY`/`WEB_PUSH_PRIVATE_KEY` are set (both or neither, checked at startup).
  - Endpoints reported gone (404/410) are removed.
  - Push text holds product names only: no prices, no health data.
  - Budget alerts now go through the same path (inbox + push, link to Οικονομικά).
- **API:** `GET/PUT /me/notification-settings`, `POST /me/push-subscriptions` (HTTPS endpoints only), `DELETE /me/push-subscriptions?endpoint=`, `POST /me/push-subscriptions/test`.
- **PWA:**
  - `/notification-settings`:
    - expiry reminders on/off, which days, summary time, low-stock mention, quiet hours
    - a device section with honest states (enabled, available, blocked by the browser, unsupported, iPhone needs Home Screen install, server push not configured), plus enable, test and turn off
    - a note that trial and budget alerts are always sent
  - Service worker `push` and `notificationclick` handlers (open or focus the app on the right screen).
  - Inbox items open their screen when tapped.
  - Signing out removes this device's push subscription, so a shared device never shows the previous account's reminders.
  - Reachable from Περισσότερα and from the inbox.
- **Tests:** 6 API tests (`test/reminders.spec.ts`, with a fake push sender and throwaway VAPID keys) and 3 shared quiet-hours/timezone tests. The full suite: **78 API + 69 shared, all passing**; typecheck clean.
- **Verified in the browser** (production PWA, the API scheduler at 60 s):
  - Within a minute of starting, the live scheduler sent each of the two dev members exactly one digest ("Λήγουν σύντομα: 1 προϊόν · Ντομάτες (έληξε) · 1 προϊόν τελειώνει"); later ticks sent nothing more (checked in the DB).
  - Tapping it opened Στο σπίτι.
  - Settings were saved and still there after a reload.
- **Not verified:**
  - Real push delivery and the service-worker handlers: the embedded preview browser blocks notifications and service workers. Covered by API tests with a fake sender; needs a check in real Chrome/Edge/Firefox and on an installed iPhone PWA (LAUNCH_CHECKLIST.md).
  - Trial reminders against a live Stripe test subscription.
- **Setup:** generate VAPID keys per environment (`npx web-push generate-vapid-keys`) and store them as Railway variables (see DEPLOYMENT.md). Dev-only keys were generated into the gitignored `apps/api/.env`.

## Earlier round: budgets and spending, the Οικονομικά tab (phase 8, part 3) ✅

- **Migration `20261130120000_spending`** (additive): `ShoppingSession.totalEnteredManually`, `ShoppingSession.note`, and an index on (householdId, state, completedAt).
- **API** (`apps/api/src/spending/`):
  - `GET /households/:id/spending?period=WEEK|MONTH&offset=0..-60`
  - `PUT /households/:id/budget` (one active budget, weekly or monthly; null removes it)
  - `POST /households/:id/purchases` (purchase outside a list; idempotent by client id; no future dates)
  - `PATCH /purchases/:id` (receipt total, store, note, date)
  - `DELETE /purchases/:id` (only purchases entered by hand; shopping trips stay, because they are linked to the pantry)
- **Data is only what members recorded:**
  - Spent = the sum of known purchase totals: the item prices from the checkout, or a typed receipt total that replaces them.
  - Purchases with no known total are counted separately and flagged, never guessed.
  - The category breakdown uses item prices only from trips whose total is the item sum. Typed receipt totals and hand-entered purchases appear as "Χωρίς ανάλυση" (not broken down).
  - Waste uses the pantry's estimates from the price paid.
  - The only computed figure, the projection, is labelled as a simple extrapolation, not a forecast.
- **Periods** are calendar months and Monday-start weeks in the household timezone (shared `periodRange`, unit-tested). Purchases are grouped by their local date.
- **Budget alerts:** every household member gets an in-app notification the first time spending reaches 80%, and again at 100%, once per period. This is checked after a checkout, a hand-entered purchase, an edit and a budget change. Realtime `spending.changed` refreshes the other members.
- **PWA, Οικονομικά tab** (replaces the "coming soon" placeholder):
  - week/month switch and previous-period navigation
  - budget card (progress bar, left/over, 80%/100% colours, editor, remove)
  - tiles: purchases, versus the previous period, food thrown away
  - fact-based insights, shown only when there is data behind them
  - a 6-period chart with a table view
  - by category, by store
  - purchase history with inline edit (receipt total, store, date, note, delete for hand-entered)
  - read-only members can view only
- **Tests:** 5 new API tests (`test/spending.spec.ts`) and 2 shared period tests. The full suite: **72 API + 66 shared, all passing**; typecheck clean.
- **Verified in the browser:** the existing trip (1,59 €) shown → budget set to 1,90 € (84%, warning) → a bakery purchase of 8,50 € entered by hand (over budget, red) → category, store and history sections → a receipt total of 2,10 € typed on the list trip (category breakdown correctly hidden) → notifications showed exactly one 80% and one 100% alert.
- **Dev data note:** the dev household now has a 1,90 € monthly budget and an 8,50 € bakery purchase from this check. Change or delete them from the Οικονομικά tab.

## Earlier round: pantry ("Στο σπίτι") + checkout to pantry (phase 8, part 2) ✅

- **API** (`apps/api/src/inventory/`): `GET/POST /households/:id/inventory`, `PATCH /inventory/:batchId` (date, type, location, opened, quantity), `POST /inventory/:batchId/consume` and `/discard` (with reason), `POST /inventory-transactions/:id/undo`, `PUT /products/:id/minimum`, `POST /lists/:listId/checkout`. No migration was needed: the models already existed.
- **Rules:**
  - Batches are never merged, because each one has its own expiry date.
  - Every change writes an `InventoryTransaction`; the sum of the deltas always equals the quantity.
  - Only the latest change to a batch can be undone, and only once. Undoing also removes the matching consumption or waste event.
  - Edits use optimistic concurrency (`version`) and client operation ids, so retried requests are safe.
  - Status (expired, today, soon, available) is computed in the household timezone using its `expiringSoonDays` setting.
- **Expiry dates are never guessed.** An item without a typed date goes to a "date pending" queue. "Has no expiry date" is an explicit user choice. Use-by and best-before are told apart, with neutral wording that makes no safety guarantee.
- **Waste cost** is estimated only from the price actually paid. With no price, it is `null`, never invented.
- **Low stock** comes from a minimum the household sets. It is only shown, plus a "To list" button. The list is **never** changed automatically.
- **Checkout ("Τέλος αγορών"):**
  - The review screen lets you choose, per bought item, whether it goes home, where it is stored (defaulted by category, changeable) and the printed date (optional).
  - It is idempotent per `checkoutKey`.
  - Two members finishing at the same moment are serialized with a row lock, so each item is added only once (tested).
  - Unbought items stay on the list. Bought ones become a completed `ShoppingSession` and are removed from the list.
- **"Already at home" hint:** adding an item the pantry still holds (non-expired) returns `alreadyHave` and shows a toast like "Έχετε ήδη 1 τεμ. στο σπίτι · λήγει 01/12/2026". The item is still added.
- **PWA screens:**
  - `/pantry`: sections for expired, expiring soon and per location; location filter chips; missing-date banner and queue; running-low list; inline actions (used 1, finished, thrown away + reason, date, move, opened today) with undo toasts.
  - `/pantry/add`
  - `/checkout/[id]`
  - The Home "Λήγουν σύντομα" card (replaces the placeholder).
  - The Περισσότερα → Στο σπίτι row (was "Σύντομα").
  - Realtime `inventory.changed` events with attribution.
- **Tests:** 10 new API tests in `test/inventory.spec.ts`. The full suite: **67 API + 64 shared, all passing**; typecheck clean.
- **Verified in the browser** (production PWA served by the API): supermarket mode → Τέλος αγορών → review (typed a use-by date for milk; tomatoes without one) → done screen (2 items home, 1 missing a date) → date queue → typed a past date → shown as "Έληξε χθες" → thrown away → undo restored it → add form (fridge suggested for yoghurt, minimum 2) → "Τελειώνουν" → "Στη λίστα" → Home card → quick-add "γάλα φρέσκο" showed the already-at-home hint.
- **Not verified:** the realtime pantry toast between two browsers (the same mechanism as lists, which was verified), and real devices.

## Earlier round: shared shopping lists + supermarket mode (phase 8, part 1) ✅

**API**
- Lists per household (the default list is created with the household), create, rename/archive (the default list can't be archived), and **duplicate a previous list**.
- Items: add, edit (name, quantity, unit, note, estimated price, actual price), check/uncheck, soft-delete with undo, and clear bought items.
- **Auto-categorisation** uses the shared categorizer.
- **Duplicate prevention:** adding an item that is already pending increases its quantity instead of adding a second row.
- **Idempotent adds:** the client generates the item id, so retries and reconnects never create duplicates.
- **Optimistic concurrency:** every item has a `version`; a stale or concurrent edit gets `409 VERSION_CONFLICT` with the current item, so nothing is silently overwritten.
- **Price memory:** the last price paid is suggested as the estimate. A price is never invented.
- **History suggestions:** items this household adds most often, with their last price.
- **Real-time `list.changed` events** carry the actor and item for attribution, and each change writes household activity.
- **Permissions:** members write, read-only members only read, outsiders get 404, and households without a plan get 402.
- Migration `20261130090000_list_item_prices` (additive) was applied to the existing dev data.
- **8 new integration tests** (57 API tests total).

**App**
- **Λίστες tab:** list cards (progress, estimated basket, «Κύρια» badge), new list, duplicate.
- **List screen:** quick-add bar (type + Enter, keyboard stays open), history suggestions that skip items already on the list, items grouped in **store-walk order**, inline editor (quantity stepper, unit, estimated price, note, delete), **undo** for delete, a collapsible «Αγορασμένα» section, «Εκκαθάριση αγορασμένων», author/buyer attribution in shared households, and a read-only mode.
- **Supermarket mode** (`/shop/:id`): sticky header with progress bar, «Απομένουν» and a **live basket total** (actual price where entered, otherwise the estimate, with the number of unpriced items shown), 72pt rows, one-tap check with haptics and an **undo** toast, and an optional actual price per bought item.
- **Quick-add button** (the brief's prominent action) on Home and Λίστες, which opens the main list with the add field focused.
- Home **list card** with progress, the next items and the estimated basket.
- Toasts for other members' changes, e.g. «Γιώργος: πρόσθεσε «Αυγά»».
- **Fixed a real bug:** the PWA's real-time socket never connected in production, because the same-origin API URL is empty and the client treated that as "not configured".

**Verified in the browser** (production build, phone size): quick-add of four items with correct categories; a second member's add and purchase appeared **live**, with an attribution toast and buyer; supermarket mode check, progress and basket total; undo confirmed against the server (the version went v2→v3, back to pending); the Home card.

**Not done yet:** «Τέλος αγορών» doesn't yet create a shopping session or move items into the pantry (that needs inventory); the offline outbox isn't persisted across app restarts (TanStack retries while the app is open, and adds are idempotent); drag-to-reorder; favourites; budgets.

## Latest round: UI/UX redesign (phase 7) ✅

- **New visual identity**: the brief's fresh-green palette, adjusted for WCAG AA. Button fills use `#15803D` because white on the brief's `#16A34A` is only 3.3:1; grey text uses `#5B6472`; warning text uses `#B45309`. Ratios were computed and recorded in DESIGN_SYSTEM.md. The dark palette is chosen separately, not inverted.
- **Inter** for all text (Greek coverage, tabular figures), loaded per weight; the app never blocks on a font failure.
- **Lucide** icons on every platform behind the same `<Icon>` API (SF Symbols/Material removed).
- **New navigation**: Αρχική · Λίστες · Διατροφή · Οικονομικά · Περισσότερα. Bottom bar on phones; a real **left sidebar on screens ≥ 900px** (brand, destinations, account). The old Σάρωση/Απόθεμα tabs are replaced.
- **Περισσότερα hub** (old Profile, reorganised): profile card with access badge, notifications (with unread count), household/family, tools listed honestly as «Σύντομα» (not tappable), preferences, account, admin entry.
- **Notifications inbox** (`/notifications`) using the existing server inbox, plus a new `POST /me/notifications/read` endpoint (covered by the API tests).
- Home: dismissible install card for browser users; calmer card hierarchy.
- Fixes found in review: tab label "Περισσότερα" truncated at 375px; `ListRow` titles squeezed by long values; welcome tagline weight.
- **Verified in the browser** (production PWA build): welcome, home and Περισσότερα on a 375px phone in light mode; home on desktop 1280px in dark mode with the sidebar. 113 automated tests and the type check pass.
- **Not done**: the brief's prominent quick-add button ships with the shopping lists (phase 8), not before it can work. Λίστες/Διατροφή/Οικονομικά show honest "in development" states. Landing and pricing website not started.

## Latest round: admin dashboard UI and family management ✅

- **Admin dashboard** (`/admin`, platform admins with a TOTP-verified session only): a desktop sidebar at ≥900px wide and a chip navigation on phones, plus a payments-mode badge.
  - **Overview:** KPI stat tiles. MRR/ARR are labelled as paying-only and not cash; collected revenue is labelled as before fees.
  - **Users:** search, filters (subscribers, trial, complimentary, suspended) and pagination.
  - **User detail:** account facts, households, Stripe subscriptions with dashboard links, suspend/reactivate, resend activation, grant/extend/make-permanent/upgrade/revoke complimentary access. The view itself is audited.
  - **Create complimentary account:** Personal or Family, permanent or until a date, internal note, activation e-mail and its language.
  - **Households** list.
  - **Plans & prices:** attach Stripe Price IDs, create a new price version for future subscribers, availability and public/hidden toggles.
  - **Finance:** Stripe balance and payouts, masked payout account, monthly collections bar chart with a table view, payments by status.
  - **Audit log:** pagination and a per-user filter.
  - **Settings:** maintenance mode, registration open/closed, announcement, support e-mail, legal links.
- **Settings are enforced by the API, not just stored:** maintenance mode returns `503 MAINTENANCE` to customers while admins keep working; closed registration still admits people who hold a pending e-mail invitation; `GET /api/v1/app/config` is public, and the Home screen shows the announcement. New integration test added (49 API tests).
- **Family screen** (`/family`, Profile → Οικογένεια): a seat meter (pending invitations count as used), members with role badges, owner actions (view-only/member, make owner, remove, all with confirmation), pending invitations with resend/revoke, and e-mail or code invitations with a role. Personal-plan owners see an honest upgrade note instead of a broken invite button.
- **Fixed:** React Native Web's `Alert.alert` does nothing in browsers, so the PWA's delete-account, leave-household and privacy dialogs silently did nothing. All dialogs now use `lib/dialogs.ts` (browser `confirm`/`alert` on web, native alerts elsewhere).
- **Verified in the browser** (production PWA build served by the API): the admin MFA gate → TOTP enrolment through the Security screen → overview, create complimentary Family account → user detail → plans → audit (shows the creation and the admin's view of the user) → family screen on a phone-sized viewport.
- **Not verified:** the confirm-dialog flows (suspend, revoke, remove) were not clicked in the preview browser because native dialogs block automation; the same API calls are covered by the integration tests. Stripe-backed panels (balance, payouts) show the honest "not configured / unreachable" states until real test keys are set.

## Verified this round

| Check | Result |
|---|---|
| `npm run typecheck` (shared, api, mobile/PWA) | 0 errors |
| Shared unit tests (vitest) | **64 passed** |
| API integration tests (node:test, real Postgres protocol via PGlite) | **48 passed**: the 22 original tests plus 26 new SaaS tests (cookie sessions and CSRF, remember-me, e-mail verification, TOTP and replay, admin hidden from users, MFA required, protected super admin, provisioning CLI end to end, registration can't create admins, suspension and audit, complimentary accounts, expiry/upgrade/revoke, Family 5 seats with pending reservations, **concurrent last-seat race**, e-mail-bound invitations, roles, signed Stripe webhooks: trial→active, duplicates, out-of-order, 3-day grace, refunds, MRR rules, member inheritance, live events ignored, live-key safety switch, production config guards) |
| Migration on existing data | Migration 2 applied to the existing dev database; existing users kept (promoted one via the CLI) |
| Production PWA build served by the API (same origin) | Manifest, icons, `sw.js` (versioned) and SPA deep links served; sign-in via httpOnly cookie, the session survives reload, no tokens readable by JavaScript; register → verify-email (real link) → plan selection (payments-off and test-mode states) → join-by-invitation |

## Not verified (and why)

- **Service-worker registration, offline shell and the update prompt** couldn't run in the embedded preview browser (it rejects service workers). The generated `sw.js` passes a syntax check. Verify in real Chrome and Safari (LAUNCH_CHECKLIST.md).
- **Real Stripe calls** (Checkout session creation, Customer Portal, balance and payouts) need your Stripe test keys. Webhook handling is fully tested with correctly signed events.
- **Docker image not built.** Docker isn't installed here.
- **No real iPhone/Android/desktop testing.**
- `expo lint` not set up.

## Status by phase

| Phase | Status |
|---|---|
| 1 Audit and backup | ✅ Audit in SAAS_PLAN.md; zip checkpoint in `backups/`. Git isn't installed, so a repository is still needed (DEPLOYMENT.md §1) |
| 2 PWA and Railway | ✅ Manifest, maskable/Apple/favicon icons, versioned service worker (no API caching, user-controlled updates, cache cleanup on logout), install guidance per platform, update banner, safe-area viewport, single-service Dockerfile (API + PWA), Railway config, staging/production, rollback and backup docs. **Offline outbox and cache for lists, pantry and checkout**. 🟡 Real-device verification (cold start offline) |
| 3 Auth and multi-tenant schema | ✅ Schema for platform roles, account status, e-mail verification, 2FA, plans/price versions, subscriptions, trial usage, complimentary grants, Stripe customers, billing events, payments, payouts, audit, settings, notifications, preferences, budgets, recipes, meal plans. Additive migration. Cookie sessions, CSRF, remember-me, verification, TOTP, suspension, session revocation |
| 4 Family | ✅ API + family management screen (seats, roles, transfer, remove, invitations), **guided Family → Personal downgrade with paused (not removed) members** |
| 5 Stripe billing and trial | ✅ Plans from DB (no hardcoded prices), Checkout with a 14-day trial for eligible users (one per e-mail hash), explicit consent, Customer Portal, invoices, webhooks (signed, idempotent, ordered), 3-day grace, restricted access, trial-ending and payment-failed notifications, own 7/3/1-day trial reminders (phase 9 round) |
| 6 Admin and complimentary | ✅ Admin API **and dashboard UI** (see the top of this file), provisioning CLI, mandatory admin 2FA, enforced platform settings |
| 7 UI/UX redesign | ✅ Palette, Inter, Lucide, 5-tab navigation, desktop sidebar, Περισσότερα hub, notifications. Quick-add. ⬜ Landing and pricing website. UI/UX Pro Max skill not installed in this environment |
| 8 Supermarket features | ✅ Shared lists, quick-add, suggestions, supermarket mode, live basket, real-time attribution, **pantry with expiry queue, consume/discard/undo, low stock, checkout to pantry, already-at-home hint, budgets and spending with alerts and purchase history**. **nutrition and barcode scanning (Open Food Facts), allergen watch**. Meal planner and recipes dropped by the owner. ⬜ Receipt photo/OCR, iPhone camera scanning |
| 9 Security/privacy/i18n/perf | ✅ Much done (see LAUNCH_CHECKLIST.md), **reminder scheduler, web push, notification settings**. **production e-mail (SMTP)**. **in-app legal texts with recorded acceptance**. ⬜ Lawyer review of the texts, real-device push check |
| 10 Testing and launch | 🟡 Automated suites green; manual device/Stripe matrix pending |

## Files added or changed this round

**API:** `prisma/schema.prisma`, `prisma/migrations/20261129120000_saas_billing_admin/`, `src/config/env.ts`, `src/auth/*` (token, cookies, totp, guard, service, controller, decorators), `src/billing/*` (entitlement, stripe, billing service/controller/module), `src/admin/*` (audit, admin service/controller/module), `src/cli/provision-admin.ts`, `src/households/*` (seats, roles, e-mail invitations, permission helpers), `src/users/users.controller.ts` (preferences, notifications, export v2, safe deletion), `src/app.factory.ts` (raw body, CSP, PWA static serving), `src/app.module.ts`, `src/common/errors.ts`, `test/helpers.ts`, `test/households.spec.ts`, `test/saas.spec.ts`, `Dockerfile`, `.env.example`, `package.json`.

**Shared:** `src/schemas.ts` (auth/MFA/billing/family DTOs and schemas).

**PWA (apps/mobile):** `public/index.html`, `public/manifest.webmanifest`, `public/icons/*`, `public/favicon.svg`, `pwa/sw.template.js`, `scripts/build-pwa.mjs`, `scripts/generate-icons.mjs`, `src/lib/pwa.ts`, `src/lib/http.ts`, `src/lib/api.ts`, `src/state/session.ts`, `src/app/_layout.tsx`, `src/app/billing.tsx`, `src/app/verify-email.tsx`, `src/app/verify-pending.tsx`, `src/app/install.tsx`, `src/app/security.tsx`, `src/app/(auth)/sign-in.tsx`, `src/app/(tabs)/profile.tsx`, `src/components/UpdateBanner.tsx`, `src/components/ui/Icon.tsx`, `src/i18n/el.ts`, `src/i18n/en.ts`, `package.json`.

**Docs:** SAAS_PLAN.md, DEPLOYMENT.md, BILLING_AND_ADMIN.md, LAUNCH_CHECKLIST.md, this file. **Root:** `.dockerignore`, `.gitignore`, `backups/`.

## Suggested next order

**Staging status (31/12/2026):** live at https://freshhomeapi-production.up.railway.app (Railway Hobby, **EU West, Amsterdam**; the environment is still named "production" but `APP_ENV=staging`). Postgres connected, super admin with 2FA, Brevo e-mail working (single sender `itsdagregor@gmail.com`; lands in spam until a domain is verified). **Private app**: no subscriptions, sign-up by invitation.

Next:
1. Invite the owner's wife by e-mail (Οικογένεια → Πρόσκληση). Check that admin → Ρυθμίσεις → "Εγγραφές" is **off** (it may have been saved as on earlier).
2. **Supermarket price comparison:** built. Waiting for Data for Greece's reply. When their file arrives, upload it in admin → Τιμές σούπερ μάρκετ (adjust the column names in `price-import.service.ts` if theirs differ).
3. Family testing on real phones; business details in admin → Ρυθμίσεις → Νομικά; simplify the Terms (no subscriptions).

Before others use it: a domain (verify in Brevo with SPF/DKIM/DMARC, set `MAIL_FROM`, add a custom domain in Railway), lawyer review of the legal texts, and new secrets for a production environment (the staging secrets were shown in a chat).
