# Build from the repo root: docker build -f apps/agent/Dockerfile .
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
RUN npm ci --include-workspace-root -w @stockpilot/db -w @stockpilot/core -w @stockpilot/agent
COPY tsconfig.base.json ./
COPY packages packages
COPY apps/agent apps/agent
RUN npm run build:packages && npm run build -w @stockpilot/agent

FROM manifests AS production-deps
# npm installs the Claude Code binary twice, for glibc and for musl. This image only needs glibc.
RUN npm ci --omit=dev -w @stockpilot/agent \
  && rm -rf node_modules/@anthropic-ai/claude-agent-sdk-linux-*-musl

FROM node:26-slim
ENV NODE_ENV=production
# The Agent SDK runs Claude Code, which writes config and cache files to HOME
ENV HOME=/home/node
WORKDIR /app
COPY --from=production-deps /app ./
COPY --from=build /app/packages/db/dist packages/db/dist
COPY --from=build /app/packages/core/dist packages/core/dist
COPY --from=build /app/apps/agent/dist apps/agent/dist
COPY apps/agent/prompts apps/agent/prompts
USER node
EXPOSE 3002
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3002/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "apps/agent/dist/worker.js"]
