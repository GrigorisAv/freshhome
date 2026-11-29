# FreshHome — Architecture

## Repository layout

```
/apps/mobile      Expo SDK 58 · React Native 0.88 · Expo Router 58 · TypeScript
/apps/api         NestJS 12 (ESM) · Prisma 7 · PostgreSQL · Socket.IO
/packages/shared  Pure TypeScript: domain vocabulary, zod schemas, date logic,
                  expiration-date parser, GS1 parser, categorizer, inventory status
/docs             This documentation
```

npm workspaces; `@freshhome/shared` is compiled to `dist/` (ESM) and used by both apps, so validation and business rules are identical on the client and the server.

## Verified versions (checked 29/11/2026)

| Package | Version | Notes |
|---|---|---|
| expo | 58.1.0 | Installed through `npx expo install`, so all native modules are SDK-matched |
| react-native | 0.88.1 | `TextInputInstance` is the ref type for inputs |
| expo-router | 58.0.33 | No longer depends on React Navigation. JS tabs come from `expo-router/js-tabs`; guards use `Stack.Protected` |
| @nestjs/* | 12.x | ESM-only; the API is `"type": "module"` with NodeNext |
| prisma | 7.10.1 | `prisma-client` generator (TS output), `prisma.config.ts`, driver adapter `@prisma/adapter-pg`. 8.0 is still a release candidate, so it was not used |
| typescript | 5.9 (api/shared), 6.0 (mobile, Expo default) | TS 7 is not used for the decorator-based API |

## Request flow

```
iPhone app ──HTTPS──▶ /api/v1/*  (NestJS)
   │                    ├─ ThrottlerGuard   (global 120/min; auth & join 10/min per IP)
   │                    ├─ JwtAuthGuard     (global; @Public() opts out)
   │                    ├─ ZodPipe          (shared schemas)
   │                    ├─ HouseholdAccessService.requireMember()  ← the authorization choke point
   │                    └─ Prisma (pg adapter) ──▶ PostgreSQL
   └──WSS──▶ /realtime (Socket.IO): rooms "household:<id>", events are hints → client refetches
```

### Authentication

- **Passwords:** Argon2id (19 MiB, t=2, p=1). Unknown e-mails still run a dummy verify, so response timing doesn't reveal which accounts exist.
- **Access token:** HS256 JWT, 15 minutes, `typ: access`. Kept in memory only on the device.
- **Refresh token:** a 256-bit opaque value. Only its SHA-256 hash is stored, and it rotates on every use. Reusing a token that was already rotated revokes the whole token family, which detects theft. Rotation claims the token with a conditional `updateMany`, so a race has exactly one winner.
- **Mobile:** the refresh token lives in the iOS Keychain (expo-secure-store, `AFTER_FIRST_UNLOCK`). Refreshes are **single-flight**: concurrent requests share one refresh, because two parallel refreshes would trip the reuse detection.
- **Password reset:** a single-use token (hash stored) valid for 1 hour. Success revokes all sessions. The forgot-password response is identical whether or not the account exists. E-mail goes through `MailService`. The only driver today is `log`, for development; production forces `disabled` until a provider is added. The app shows an honest notice when delivery isn't configured.
- **Sign in with Apple:** `POST /auth/apple` verifies the identity token against Apple's JWKS (RS256, `iss`, `aud` = `APPLE_BUNDLE_ID`, `exp`), then links by subject, or by verified e-mail. If `APPLE_BUNDLE_ID` is unset it returns `503 APPLE_SIGN_IN_NOT_CONFIGURED`. The mobile button arrives together with an Apple Developer team and `expo-apple-authentication`.

### Household isolation

- Every household-owned table has `householdId`, which is indexed.
- Services must call `HouseholdAccessService.requireMember(userId, householdId)` and scope every query by that `householdId`.
- Non-members get **404**, not 403, so household ids can't be probed. Malformed ids are rejected before any query runs.
- Invitation codes use 8 characters from a 32-symbol unambiguous alphabet (40 bits). Only the hash is stored, they expire after 72 hours by default, they're single-use with an atomic claim, and they're rate-limited like credentials. Only the owner can create them.
- The integration tests (`apps/api/test/households.spec.ts`) call every household route as a non-member.

### Real-time sync

- Socket.IO namespace `/realtime`, authenticated with the access token at handshake.
- On connect, the server joins the socket to each of the user's household rooms. When a household is created or joined later, the client sends `household.subscribe`, and the server checks membership again before joining.
- Events (`household.member_joined`, `household.member_left`, `household.updated`; list and inventory events in Phase 2) carry ids, not data. Clients invalidate their TanStack Query caches and refetch, so the server stays the single source of truth.
- Members who leave or are removed are evicted from the room right away.
- For several API instances, add the Socket.IO Redis adapter (documented in DEVELOPMENT_SETUP.md). A single Railway instance needs nothing.

### Offline and conflicts (designed now, built in Phase 2/5)

- **Client:** expo-sqlite stores the cached list and inventory plus an outbox of mutations. Each mutation has a client-generated UUID `operationId`.
- **Server:** `SyncOperation (householdId, operationId)` is unique. Replays return the stored result and are never re-applied.
- **Quantities:** batches and list items carry a `version`. Writes send the version they saw. On a mismatch the server returns 409 with the current state, and the client shows a merge prompt. Inventory changes are never silently overwritten.
- **Deletes vs edits:** an edit to a deleted row returns 410, and the client offers to restore it or drop the change.
- **Checkout:** `ShoppingSession.checkoutKey` is unique, and `InventoryBatch.sessionItemId` is unique. A retried or reconnected checkout can't create duplicate batches.
- **Inventory audit:** `InventoryTransaction` is append-only. `batch.quantity` is a projection updated in the same DB transaction. Undo is a reversing transaction (`reversesId`).

### Expiration-date OCR (Phase 3; parser done in Phase 1)

```
camera frame → (iOS) Apple Vision VNRecognizeTextRequest in a custom Expo module
            → lines + confidences → @freshhome/shared parseExpirationText()
            → candidates with kind (USE_BY / BEST_BEFORE / EXPIRY / MANUFACTURED / LOT),
              precision (DAY / MONTH), confidence, ambiguity and reasons
            → review sheet: the person always confirms or corrects, and nothing is saved silently
```

The parser is deterministic and covered by 30+ tests. It handles DD/MM/YYYY, DD.MM.YY, ISO, month names in Greek and English, month/year as the end of the month, DD/MM without a year, compact digits (only when labelled), OCR digit confusion (O→0, I→1), labels on the previous line, and lot and production dates. It always assumes day-first order and records that assumption. It never fabricates a date.

GS1 DataMatrix/128 payloads (AI 17/15/16/11/10) are parsed by `parseGs1()`. Plain EAN/UPC codes are never assumed to contain dates.

Images stay on the device and are not uploaded. Cloud OCR, if added later, must be opt-in and configured explicitly.

### Notifications (Phase 4 design)

`NotificationJob` rows are the durable schedule. `dedupeKey` (e.g. `expiry:<batch>:<user>:3`) is unique. A worker sends due jobs through the Expo Push API, respecting each member's quiet hours and preferences. Changing a batch's expiry, consuming it or discarding it cancels and reschedules its jobs in the same transaction. The app never relies on running in the background. Copy distinguishes use-by (safety) from best-before (quality) and makes no food-safety claims.

### Error contract

Every error is `{ statusCode, code, message, issues? }`. `code` is stable and maps to `errors.<code>` in the app's i18n. Validation `issues[].message` values are i18n keys (`validation.email`). Raw server text is never shown to users.

## Mobile app structure

```
src/app/            routes (Expo Router)
  _layout.tsx       providers, Stack.Protected guards: signed out → (auth); no household → onboarding; else (tabs)
  (auth)/           welcome, sign-in, sign-up, forgot-password
  (tabs)/           index (Αρχική), list, scan, inventory, profile + custom TabBar
  onboarding, join (deep link), invite (modal), reset-password (deep link)
src/components/ui   design-system primitives
src/theme           tokens + ThemeProvider (system/light/dark preference)
src/i18n            el (source of truth, typed) + en (must match the shape)
src/lib             http, api, queries, realtime, errors, forms, format, haptics, kv
src/state           zustand: session, preferences
```

**State:** server state lives in TanStack Query. App/UI state (session, preferences) lives in Zustand. Secrets go to SecureStore. Phase 2 adds SQLite for offline data.
