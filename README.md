# FreshHome

A household assistant for iPhone: shared grocery lists, a food inventory with per-batch expiration dates, and gentle reminders. Greek first, English optional.

- `apps/mobile`: Expo (SDK 58) React Native app
- `apps/api`: NestJS + PostgreSQL (Prisma) API with real-time sync
- `packages/shared`: validation and domain logic shared by both
- `docs/`: [SaaS plan](docs/SAAS_PLAN.md) · [Progress](docs/IMPLEMENTATION_PROGRESS.md) · [Deployment (Railway)](docs/DEPLOYMENT.md) · [Billing, payouts, admin](docs/BILLING_AND_ADMIN.md) · [Launch checklist](docs/LAUNCH_CHECKLIST.md) · [Architecture](docs/ARCHITECTURE.md) · [Design system](docs/DESIGN_SYSTEM.md) · [Database](docs/DATABASE_SCHEMA.md) · [Local setup](docs/DEVELOPMENT_SETUP.md)

Delivered as a **PWA** (iPhone, iPad, Android, Windows, macOS) from a single Railway service — no app stores.

```bash
npm install && npm run build:shared
npm test && npm run typecheck
```

See [DEVELOPMENT_SETUP.md](docs/DEVELOPMENT_SETUP.md) to run the stack locally (no Docker required).
