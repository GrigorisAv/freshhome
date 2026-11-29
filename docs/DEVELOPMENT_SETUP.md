# FreshHome — Development Setup

## Prerequisites

- Node.js 22.12+ or 24 (developed on 24.14), npm 11
- One of:
  - **No database install:** the bundled PGlite dev database (`npm run db:dev -w @freshhome/api`)
  - PostgreSQL 15+ locally or in Docker: `docker run -d --name freshhome-db -e POSTGRES_USER=freshhome -e POSTGRES_PASSWORD=freshhome -e POSTGRES_DB=freshhome -p 5432:5432 postgres:17`

## First run

```bash
npm install                                    # all workspaces
npm install-scripts approve prisma @prisma/engines   # npm 11 blocks install scripts by default; already recorded in package.json "allowScripts"
npm run build:shared
cp apps/api/.env.example apps/api/.env         # then set JWT_ACCESS_SECRET (and DATABASE_URL if not using PGlite)
```

For the PGlite dev DB, set `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/postgres?sslmode=disable`.

```bash
# terminal 1 — database (PGlite applies migrations itself; for real PostgreSQL run `npm run prisma:migrate:deploy -w @freshhome/api`)
npm run db:dev -w @freshhome/api
# terminal 2 — API on :3000
npm run start:dev -w @freshhome/api
# terminal 3 — app
cd apps/mobile
EXPO_PUBLIC_API_URL=http://<your-LAN-IP>:3000 npx expo start
```

On Windows PowerShell, set the variable with `$env:EXPO_PUBLIC_API_URL="http://<LAN-IP>:3000"` before `npx expo start`. A phone can't reach `localhost` on your computer, so use the computer's LAN IP.

### Web preview

`npx expo start --web` is for UI review only. SecureStore falls back to `localStorage` on web, so never use real accounts there. The camera, haptics and OCR need a device.

### iPhone development build (no Mac needed)

The app uses native modules that Expo Go doesn't include (SecureStore with Keychain options, SQLite, and Camera and Vision in Phase 3), so use a **development build**:

```bash
npx eas-cli@latest login
npx eas-cli@latest build --profile development --platform ios
```

This needs an Apple Developer Program membership ($99/year). EAS registers your device, builds in the cloud and gives you an install link. Then run `npx expo start --dev-client`.

## Tests and checks

```bash
npm test          # shared unit tests (vitest) + API integration tests (node:test)
npm run typecheck # shared, api, mobile
```

The API integration tests start an in-process **PGlite** server, speaking the real Postgres wire protocol, and apply the real migration SQL. The production driver stack (`pg` + `@prisma/adapter-pg`) is exercised without Docker.

## Database changes

1. Edit `apps/api/prisma/schema.prisma`.
2. With a real PostgreSQL: `npm run prisma:migrate:dev -w @freshhome/api -- --name <change>`.
   Without one, generate the SQL offline: `npx prisma migrate diff --from-schema <old> --to-schema prisma/schema.prisma --script`, then save it as a new folder in `prisma/migrations/`.
3. Migrations are forward-only. Never edit an applied migration.

## Deployment — Railway (when you are ready; nothing is deployed automatically)

1. Create a Railway project and add the **PostgreSQL** plugin (PostgreSQL 15+ is required for `NULLS NOT DISTINCT`).
2. Add a service from this repository. `railway.json` selects `apps/api/Dockerfile` (built from the repo root) and the `/health` healthcheck.
3. Set the service variables:
   - `DATABASE_URL` = `${{Postgres.DATABASE_URL}}`
   - `JWT_ACCESS_SECRET` = 48+ random bytes (see `.env.example`)
   - `NODE_ENV=production`, `APP_PUBLIC_URL=freshhome://`, `CORS_ORIGINS` (empty is fine for native apps)
   - `APPLE_BUNDLE_ID` once Sign in with Apple is configured
4. Deploy. The container runs `prisma migrate deploy` and then starts the server. Readiness can be checked at `/health/ready`.
5. Point the app at it: set `EXPO_PUBLIC_API_URL=https://<service>.up.railway.app` in the EAS build profile.

**Scaling to more than one instance:** add Redis and the `@socket.io/redis-adapter` so real-time events reach sockets on every instance.

### Backup strategy

- **Railway built-in:** enable scheduled backups on the PostgreSQL service (daily, 7+ days retained).
- **Off-platform (recommended):** a daily `pg_dump --format=custom "$DATABASE_URL" | gzip` from a Railway cron service or GitHub Action to S3-compatible storage (e.g. Cloudflare R2 or Backblaze B2), with server-side encryption and a 30-day lifecycle rule.
- **Restore drill:** each month, restore the latest dump into a scratch database with `pg_restore --clean --no-owner` and run `/health/ready` against it.
- **Before every migration:** take a manual snapshot.

## Expo EAS and TestFlight

1. `npx eas-cli@latest init`, which links the app to your Expo account (adds `extra.eas.projectId` to app.json).
2. Change `ios.bundleIdentifier` in `apps/mobile/app.json` from the placeholder `com.freshhome.app` to an identifier you own.
3. `npx eas-cli@latest build --profile production --platform ios`. EAS creates the certificates and provisioning profile.
4. `npx eas-cli@latest submit --platform ios` uploads to App Store Connect, and the build then appears in TestFlight.
5. Add testers in App Store Connect → TestFlight (internal testers need no review).

## External integrations and their status

| Integration | Status | What you need to do |
|---|---|---|
| Sign in with Apple | Server endpoint implemented and tested (returns 503 when not configured) | Apple Developer team: enable the capability, set `APPLE_BUNDLE_ID`, then add `expo-apple-authentication` (planned for the Phase 3 device build) |
| Password-reset e-mail | `MailService` with a dev `log` driver; production is `disabled` | Choose a provider and add a driver (one class) |
| Push notifications | Schema ready (Phase 4) | Apple Push Notification key (EAS can create it); Expo push tokens |
| Open Food Facts | Phase 3 | None for read access; send a descriptive User-Agent, respect rate limits, attribute under ODbL |
| Apple Vision OCR | Phase 3 (parser done) | Custom Expo module, which requires a development build |

## Dev database (PGlite)

- Data lives in `apps/api/.pglite`. Migrations are applied automatically when `node scripts/pglite-dev.mjs` starts.
- Stop it with Ctrl+C rather than killing the process: an abrupt kill can leave the folder unable to start ("PGlite failed to initialize properly").
- If that happens, move the folder aside (do not delete it if you want to inspect it) and start again; a fresh, empty database is created. Example: `mv apps/api/.pglite apps/api/.pglite-broken-$(date +%Y%m%d)`. These copies are ignored by Git.
- An earlier dev database is kept in `apps/api/.pglite-broken-20261129-2152`.
- Local test account in the current dev database (local development only, not a real person): `dokimi@freshhome.test` / `dev-test-password-2026`. Create a super admin with `npm run admin:provision` (see BILLING_AND_ADMIN.md).
