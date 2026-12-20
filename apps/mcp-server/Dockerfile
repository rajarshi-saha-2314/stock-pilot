# Build from the repo root: docker build -f apps/mcp-server/Dockerfile .
FROM node:26-slim AS manifests
WORKDIR /app
# All manifests, because npm checks the lockfile against every workspace
COPY package.json package-lock.json ./
COPY packages/db/package.json packages/db/
COPY packages/core/package.json packages/core/
COPY apps/agent/package.json apps/agent/
COPY apps/mcp-server/package.json apps/mcp-server/
COPY apps/web/package.json apps/web/

FROM manifests AS build
RUN npm ci --include-workspace-root -w @stockpilot/db -w @stockpilot/core -w @stockpilot/mcp-server
COPY tsconfig.base.json ./
COPY packages packages
COPY apps/mcp-server apps/mcp-server
RUN npm run build:packages && npm run build -w @stockpilot/mcp-server

FROM manifests AS production-deps
RUN npm ci --omit=dev -w @stockpilot/mcp-server

FROM node:26-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=production-deps /app ./
COPY --from=build /app/packages/db/dist packages/db/dist
COPY --from=build /app/packages/core/dist packages/core/dist
COPY --from=build /app/apps/mcp-server/dist apps/mcp-server/dist
# The one-off migrate service uses this image too, and needs the migrations and the catalog
COPY packages/db/drizzle packages/db/drizzle
COPY data/catalog data/catalog
USER node
EXPOSE 3001
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3001/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "apps/mcp-server/dist/http.js"]
