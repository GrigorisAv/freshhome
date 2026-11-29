# FreshHome — single production image: API + WebSocket + PWA (same origin).
# Build from the repository root:
#   docker build -f apps/api/Dockerfile -t freshhome .

# ---- 1. Build everything (shared, API, PWA) ---------------------------------
FROM node:24-bookworm-slim AS build
WORKDIR /repo
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/mobile/package.json apps/mobile/
RUN npm ci --ignore-scripts && npm rebuild prisma @prisma/engines
COPY packages/shared packages/shared
COPY apps/api apps/api
COPY apps/mobile apps/mobile
# The PWA is served by the API, so its API base URL is same-origin (empty).
ENV EXPO_PUBLIC_API_URL=""
RUN npm run build -w @freshhome/shared \
 && npm run build -w @freshhome/api \
 && npm run build:web -w mobile

# ---- 2. Production dependencies only (API + shared) ------------------------
FROM node:24-bookworm-slim AS deps
WORKDIR /repo
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/mobile/package.json apps/mobile/
RUN npm ci --omit=dev --ignore-scripts --workspace @freshhome/api --workspace @freshhome/shared --include-workspace-root=false \
 && npm rebuild prisma @prisma/engines

# ---- 3. Runtime --------------------------------------------------------------
FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /repo
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=deps --chown=node:node /repo/node_modules ./node_modules
COPY --from=build --chown=node:node /repo/packages/shared/package.json packages/shared/
COPY --from=build --chown=node:node /repo/packages/shared/dist packages/shared/dist
COPY --from=build --chown=node:node /repo/apps/api/package.json apps/api/
COPY --from=build --chown=node:node /repo/apps/api/dist apps/api/dist
COPY --from=build --chown=node:node /repo/apps/api/prisma apps/api/prisma
COPY --from=build --chown=node:node /repo/apps/api/prisma.config.ts apps/api/
COPY --from=build --chown=node:node /repo/apps/mobile/dist apps/web
ENV WEB_DIST_DIR=/repo/apps/web
WORKDIR /repo/apps/api
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# Forward-only migrations, then start. A failed migration stops the deploy (Railway keeps the previous release running).
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/src/main.js"]
