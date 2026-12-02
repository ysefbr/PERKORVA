# One image for api (SURFACE=tenant), admin-api (SURFACE=platform), worker and the pre-deploy
# migrator (plan §27.2). Node 22 LTS, non-root, tini as PID 1.
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/contracts/package.json packages/contracts/
COPY packages/ui/package.json packages/ui/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/admin/package.json apps/admin/
COPY apps/card/package.json apps/card/
RUN npm ci
COPY packages/contracts packages/contracts
COPY apps/api apps/api
RUN npm run build --workspace @lp/contracts && npm run build --workspace @lp/api
RUN npm prune --omit=dev

FROM node:22-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends tini && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /app/node_modules node_modules
COPY --from=build --chown=node:node /app/package.json package.json
COPY --from=build --chown=node:node /app/packages/contracts/package.json packages/contracts/package.json
COPY --from=build --chown=node:node /app/packages/contracts/dist packages/contracts/dist
COPY --from=build --chown=node:node /app/apps/api/package.json apps/api/package.json
COPY --from=build --chown=node:node /app/apps/api/dist apps/api/dist
COPY --chown=node:node db db
USER node
ENTRYPOINT ["/usr/bin/tini", "--"]
# Railway start commands: api/admin-api → node apps/api/dist/src/server.js
#                         worker        → node apps/api/dist/src/worker.js
#                         pre-deploy    → node apps/api/dist/src/migrate.js
CMD ["node", "apps/api/dist/src/server.js"]
