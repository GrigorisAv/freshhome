# FreshHome — Billing, Payouts, Administration

## 1. How billing works (architecture)

```
User → /billing (plan + explicit consent) → POST /api/v1/billing/checkout
     → Stripe Checkout (Apple Pay / Google Pay / card, SCA handled by Stripe)
     → Stripe creates the subscription (14-day trial) → webhook → POST /api/v1/billing/webhook
     → signature verified → event stored once (BillingEvent) → Subscription row updated
     → EntitlementService computes access → app unlocks
```

- Access is **never** granted from the success redirect, only from verified webhooks.
- The server is the only authority on access (`GET /api/v1/billing/entitlement`). The client only routes based on it.
- Precedence: **Super admin → complimentary grant → own subscription (trial / active / past-due inside the 3-day grace) → membership in a household whose owner has Family → restricted.**
- Restricted accounts keep their data and can still open Billing, Profile (data export, account deletion) and Security.
- No card data touches FreshHome. Checkout and the Customer Portal are hosted by Stripe.

## 2. Stripe setup (test mode first)

1. Create a Stripe account at dashboard.stripe.com with country **Greece** and currency **EUR**, and complete business verification (company or sole proprietor details, representative ID, bank account).
2. Stay in **Test mode** (toggle top right).
3. **Products and prices.** Product catalogue → create two products:
   - **FreshHome Προσωπικό**: recurring prices **€2.99 / month** and **€29.99 / year**, currency EUR.
   - **FreshHome Οικογενειακό**: recurring prices **€4.99 / month** and **€49.99 / year**.
   - Tax behaviour: **inclusive** (consumer prices include VAT). Confirm the tax set-up with your accountant first (LAUNCH_CHECKLIST.md §Tax). Stripe Tax can calculate EU VAT if you enable it.
   - Do **not** set a trial on the Price. The app adds the 14-day trial only for eligible customers.
4. **Connect the prices to the app.** Copy each `price_...` id. As super admin, open **Admin → Plans & prices** and paste each ID into its price row (or call `PATCH /api/v1/admin/prices/:id`). Until a Price id is set, the app shows "not available for purchase yet" for that plan.
5. **Webhook.** Developers → Webhooks → Add endpoint `https://<domain>/api/v1/billing/webhook` with these events:
   `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `customer.subscription.trial_will_end`, `customer.subscription.paused`, `customer.subscription.resumed`, `invoice.paid`, `invoice.payment_succeeded`, `invoice.payment_failed`, `charge.refunded`, `charge.dispute.created`, `payout.created`, `payout.updated`, `payout.paid`, `payout.failed`, `payout.canceled`.
   Copy the signing secret into `STRIPE_WEBHOOK_SECRET`.
   For local testing use `stripe listen --forward-to localhost:3000/api/v1/billing/webhook`.
6. **Customer Portal.** Settings → Billing → Customer portal → enable: update payment method, view invoices, cancel subscription (at period end), switch plans between the four prices (proration shown by Stripe before confirming).
7. **Emails.** Settings → Billing → Subscriptions and emails: enable *trial ending reminders*, *failed payment* emails and *Smart Retries* (retry schedule). The app adds in-app notifications for `trial_will_end` and failed payments.
8. **Keys.** Developers → API keys → put the **test** secret key (or a restricted key with Checkout, Customers, Subscriptions, Billing Portal, Balance, Payouts and Accounts read) into `STRIPE_SECRET_KEY`.

### Apple Pay and Google Pay
- Stripe-hosted Checkout shows Apple Pay (Safari on Apple devices with a card in Wallet) and Google Pay (Chrome with a saved card) **automatically** when they're enabled in Settings → Payment methods. Recurring payments and trials are supported through Checkout.
- No domain verification is needed for Stripe-hosted Checkout (it runs on checkout.stripe.com). If you later embed Payment Element in your own pages, register your domain for Apple Pay in Stripe.
- Cards (Visa, Mastercard and others) are always shown as the fallback.
- Verify on real devices in test mode: iPhone Safari (Apple Pay), Android Chrome (Google Pay), desktop Chrome (card).

### Test scenarios (Stripe test cards)
| Scenario | How |
|---|---|
| Trial → paid | Subscribe with `4242 4242 4242 4242`, then Stripe **test clocks** to advance 14 days |
| Failed renewal / grace | Card `4000 0000 0000 0341` (attaches, then fails), advance the clock past trial end |
| SCA / 3-D Secure | `4000 0027 6000 3184` |
| Cancel during trial | Customer Portal → cancel. No charge occurs |
| Duplicate / out-of-order webhooks | Automated tests cover this (`apps/api/test/saas.spec.ts`); also "Resend" an event in the Dashboard |

## 3. Going live (requires your explicit approval)

1. Complete every item in LAUNCH_CHECKLIST.md (legal, tax, myDATA, test matrix).
2. Switch the Dashboard to Live mode, recreate the products and prices (live ids differ), create the live webhook, and copy the live keys.
3. In Railway **production**: set `STRIPE_SECRET_KEY=sk_live_...`, the live `STRIPE_WEBHOOK_SECRET`, and **`STRIPE_LIVE_MODE_APPROVED=true`**. The server refuses to boot with a live key without that flag.
4. Attach the live `price_...` ids to the plans (admin API).
5. Make one real purchase with your own card, then refund it from the Dashboard.

## 4. Revolut payouts

Payments flow **Customer → Stripe → your payout bank account**. FreshHome never moves money and never needs Revolut credentials or API access.

1. Use a **Revolut Business** EUR account in the name of the same legal entity (or sole proprietor) as the Stripe account. Personal accounts generally do not satisfy Stripe's terms for business payouts. **Check eligibility with Stripe and Revolut** (country of the IBAN, account holder name match) before relying on it.
2. Stripe Dashboard → Settings → **Payouts** (Bank accounts and scheduling) → add bank account → enter the Revolut Business **EUR IBAN** and account holder name exactly as Revolut shows them. Stripe may make a micro-deposit or ask for a statement to verify it.
3. Payout schedule: Settings → Payouts → **Automatic**, e.g. daily or weekly. New accounts have an initial holding period set by Stripe.
4. **Review:** Balance → Payouts (status, arrival dates, failures). Failed payouts appear there with a reason; the app's admin Financial view also shows them (`GET /api/v1/admin/finance`, masked to the bank name and last 4 digits only).
5. Changing the bank account is done **only in the Stripe Dashboard**, never in FreshHome.

## 5. Super administrator

- Created **only** by the server-side CLI: `npm run admin:provision -w @freshhome/api` with `SUPERADMIN_EMAIL` set. Public registration always creates `platformRole = USER`. This is tested.
- The account is **protected** (it can't be deleted, suspended or demoted through the API) and has **permanent Family access without any payment details**.
- Admin endpoints need `ADMIN`/`SUPER_ADMIN` **and** a session verified with TOTP 2FA. Users get `404` for `/api/v1/admin/*`, so the admin surface is not revealed.
- Every admin write, and every admin *view* of a customer's details, is written to `AuditLog` (actor, action, target, time, change details; never secrets).

### Admin dashboard (/admin in the app) and its API
| Purpose | Endpoint |
|---|---|
| KPIs: users, trials, active, Personal/Family, family members, complimentary, failed payments, conversion, churn, MRR/ARR (paying only), collected revenue | `GET /admin/overview` |
| Users (search, filters, pagination) / detail with Stripe links | `GET /admin/users`, `GET /admin/users/:id` |
| Suspend / reactivate | `POST /admin/users/:id/status` |
| Create complimentary account (Personal/Family, optional expiry, note, invite e-mail) | `POST /admin/complimentary-accounts` |
| Grant complimentary access to an existing user (any Stripe subscription is set to cancel at period end, so there are no future charges) | `POST /admin/users/:id/complimentary` |
| Extend, upgrade Personal→Family, revoke | `PATCH /admin/grants/:id`, `POST /admin/grants/:id/revoke` |
| Resend activation | `POST /admin/users/:id/resend-activation` |
| Households (owner, members, plan, status, invitations) | `GET /admin/households` |
| Plans, new price version (future subscribers only), availability, member limit (as a new plan) | `GET/POST/PATCH /admin/plans`, `POST/PATCH /admin/prices` |
| Settings (branding, maintenance, registration, trial, announcements, support, legal links, feature flags, e-mail templates) | `GET /admin/settings`, `PUT /admin/settings/:key` |
| Audit log | `GET /admin/audit` |
| Finance: Stripe mode, balance (available/pending), payouts, masked payout account, local gross/refunds/tax by month | `GET /admin/finance` |

### Complimentary access rules
- No card, no Stripe customer, no trial. Full features of the granted tier.
- An expired or revoked grant leads to **restricted access, never to a charge**. To pay, the person must choose a plan and authorise payment themselves.
- Price changes create **new price versions for future subscribers**. Existing subscribers keep their price; migrating them is a separate Stripe procedure with customer notice and consent.

## 6. Family plans

- The **owner pays**. Members (up to 5 accounts in total, owner included) need no subscription and get no separate trial.
- Roles: **OWNER** (manage members, invitations, billing), **MEMBER** (read and write shared data), **READ_ONLY** (view only). This is enforced server-side in `HouseholdAccessService`.
- Invitations: by e-mail (bound to that address) or by link/code. They are single-use, expire after 72 hours, and can be revoked or resent (resending issues a new code). **Pending invitations reserve seats**, and seat checks run under a row lock, so concurrent invites or joins can't overbook (tested).
- **Downgrade or cancellation:** access continues until the paid or trial period ends. After that the household is restricted; **no shared data is deleted**, and the owner can remove members or export data. Members never inherit billing details. The guided downgrade screen is still to be built (see IMPLEMENTATION_PROGRESS.md).

## Plan switching in the Customer Portal (Family ↔ Personal)

The app opens Stripe's Customer Portal directly on the plan change (`flow_data.type = subscription_update`). In the Stripe Dashboard → Settings → Billing → Customer portal:

1. Enable **Customers can switch plans** and add the FreshHome Personal and Family prices (monthly and yearly).
2. Choose the proration and timing you want (for example, downgrades at the end of the billing period). Stripe shows the result to the customer before they confirm; FreshHome reads the outcome from the `customer.subscription.updated` webhook.
3. When a downgrade takes effect, FreshHome pauses (does not remove) the other members, cancels pending invitations and notifies everyone. Switching back to Family restores access automatically.
