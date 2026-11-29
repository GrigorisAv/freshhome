# FreshHome — Project Plan

FreshHome is an iPhone-first household assistant for grocery lists, food inventory and expiration dates. It is built for a couple sharing a home, with an architecture that supports more members and later commercial use.

## Product principles

1. **Assistant, not inventory software.** Lead with what matters today: what expires, what runs out, what to buy. Hide bookkeeping.
2. **Never invent data.** OCR dates, predictions and price estimates are suggestions until a person confirms them. Estimates are labelled as estimates.
3. **Fewest taps, one hand.** Common actions need 1–2 taps from the tab bar and sit within thumb reach.
4. **Works in the supermarket.** The shopping list must work offline and sync safely afterwards.
5. **Shared by default, isolated by design.** Members see the same household in real time. No household can ever see another's data.
6. **Greek first.** Natural Greek copy, DD/MM/YYYY dates, EUR, metric units and the Europe/Athens timezone, with English as an option.

## Roadmap

| Phase | Scope | Status |
|---|---|---|
| 1 — Foundation | Monorepo, schema (all models), design system, auth (email/password, refresh rotation, reset), households and invitations, navigation, localization, real-time channel, deployment scaffolding | **Done** (see IMPLEMENTATION_PROGRESS.md) |
| 2 — Core household | Home dashboard data, shared shopping lists, supermarket mode, inventory batches and transactions, checkout to inventory (idempotent), real-time list sync | Next |
| 3 — Smart scanning | Camera, barcode (EAN/UPC) and Open Food Facts lookup with a household catalog, Apple Vision OCR native module wired to the shared expiration parser, batch scanning, pending-expiry queue | |
| 4 — Intelligence | Expo push and durable notification jobs, auto-replenishment, consumption statistics, duplicate-purchase prevention, analytics | |
| 5 — Advanced | SQLite offline queue and conflict UI, recipes, shopping history, accessibility and performance passes | |
| 6 — Deployment | Railway production, backups, EAS builds, TestFlight, readiness review | Scaffolding done in Phase 1 |

## Definition of done (per phase)

1. Tests pass (`npm test`).
2. Type checks pass (`npm run typecheck`).
3. UI reviewed on the web preview, and in an iOS development build once one is available.
4. IMPLEMENTATION_PROGRESS.md is updated, including what is **not** done or not verified.

## External prerequisites (owner: product owner)

| Need | Why | When |
|---|---|---|
| Apple Developer Program membership | Development builds on a device, Sign in with Apple, push notifications, TestFlight | Before Phase 3 device testing |
| Expo account (EAS) | Cloud iOS builds without a Mac | Before the first device build |
| Railway account | Hosted API and PostgreSQL | Phase 6 (optional earlier) |
| Transactional e-mail provider (e.g. Postmark, Resend, SES) | Password-reset e-mails in production | Before public beta |
| Open Food Facts usage | Product lookup; free, but needs a descriptive User-Agent and attribution (ODbL) | Phase 3 |
