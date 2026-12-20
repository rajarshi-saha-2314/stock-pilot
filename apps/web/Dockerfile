# Build from the repo root: docker build -f apps/web/Dockerfile .
FROM node:26-slim AS build
WORKDIR /app
# All manifests, because npm checks the lockfile against every workspace
COPY package.json package-lock.json ./
COPY packages/db/package.json packages/db/
COPY packages/core/package.json packages/core/
COPY apps/agent/package.json apps/agent/
COPY apps/mcp-server/package.json apps/mcp-server/
COPY apps/web/package.json apps/web/
RUN npm ci --include-workspace-root -w @stockpilot/db -w @stockpilot/core -w @stockpilot/web
COPY tsconfig.base.json ./
COPY packages packages
COPY apps/web apps/web
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build:packages && npm run build -w @stockpilot/web

FROM node:26-slim
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
# Docker sets HOSTNAME to the container id, and Next.js would listen only on that address
ENV HOSTNAME=0.0.0.0 PORT=3000
WORKDIR /app
# The standalone output already contains the few node_modules files it needs
COPY --from=build /app/apps/web/.next/standalone ./
COPY --from=build /app/apps/web/.next/static apps/web/.next/static
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "apps/web/server.js"]
