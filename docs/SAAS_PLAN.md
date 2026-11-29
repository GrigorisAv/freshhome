# FreshHome SaaS — Audit, Plan and Checklist

_Started 29/11/2026. These requirements override the earlier iOS/App Store brief._

## 1. Audit of the existing project (before the SaaS work)

| Area | State found | Decision |
|---|---|---|
| Mobile client | Expo SDK 58 + React Native 0.88, Expo Router; already renders on the web through react-native-web (verified in the browser) | **Keep.** It becomes the PWA: one codebase for iPhone, Android, iPad and desktop browsers. No rewrite |
| Distribution | EAS/App Store plan (`eas.json`) | Replaced by a PWA on Railway. `eas.json` is kept but unused |
| API | NestJS 12, Prisma 7, PostgreSQL, Socket.IO; 22 integration tests | Keep and extend |
| Auth | Argon2id, rotating refresh tokens, reset flow | Keep. **Security gap for the web:** the refresh token lived in `localStorage` on web. It moves to an `httpOnly; Secure; SameSite=Strict` cookie |
| Tenancy | Households with OWNER/MEMBER and a single choke point (`HouseholdAccessService`) | Extend with READ_ONLY, a 5-seat limit, email invitations, and personal vs family workspaces |
| Billing / admin | None | New: plans and price versions, Stripe Checkout/Portal/webhooks, entitlements, platform roles, complimentary grants, audit log, 2FA |
| Design | Sage palette, SF Symbols | Move to the brief's green palette and Lucide icons in the redesign phase. The tokens make the palette change mechanical |
| Data | Development test data only (PGlite) | Migrations are additive. Nothing existing is dropped |
| Version control | **Git is not installed on this machine** | Checkpoint taken as `backups/freshhome-20261129-phase1-foundation.zip`. Install Git and push to GitHub before the first deploy (see DEPLOYMENT.md) |
| UI/UX Pro Max skill | **Not installed in this environment** | Design work follows DESIGN_SYSTEM.md by hand |

## 2. Architecture changes

- **One Railway service** serves the API (`/api/v1`), the WebSocket (`/realtime`) and the PWA's static files from the same origin. There is no CORS for the app, cookies stay first-party, and there's one deploy unit. PostgreSQL is a Railway plugin (persistent volume). Nothing important is stored in the container.
- **Entitlements are computed on the server** from complimentary grants, the subscription state and the platform role. The client only displays them.
- **Stripe is the billing source of truth.** The local `Subscription` rows are a projection maintained only by verified, idempotent webhooks, never by the Checkout success redirect.
- **Admin access** requires `platformRole` ∈ {SUPER_ADMIN, ADMIN} **and** an access token issued after TOTP verification. Every admin write goes to `AuditLog`.

## 3. Phases and checklist

Legend: ✅ done and tested · 🟡 done, needs external setup or a real device · ⏳ not started

### Phase 1 — Audit and backup
- ✅ Audit (above) · ✅ zip checkpoint · ⏳ Git repository (install Git first)

### Phase 2 — PWA and Railway
- see IMPLEMENTATION_PROGRESS.md for the live status

### Phase 3 — Auth and multi-tenant schema
### Phase 4 — Family households
### Phase 5 — Stripe billing and 14-day trial
### Phase 6 — Super Administrator and complimentary access
### Phase 7 — UI/UX redesign (green palette, Lucide, Inter, new navigation, desktop sidebar)
### Phase 8 — Supermarket features (lists, supermarket mode, inventory, budgets, meal planner, nutrition)
### Phase 9 — Security, privacy, localization, performance
### Phase 10 — Test matrix, staging, launch

Detailed status for every item is kept in **IMPLEMENTATION_PROGRESS.md**.
