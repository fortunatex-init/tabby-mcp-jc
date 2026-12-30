# Standalone MCP discovery over stdio. The Tabby plugin and native bridge need a host.
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
RUN corepack pnpm install --frozen-lockfile
COPY tsconfig.json webpack.config.mjs ./
COPY src/ ./src/
RUN corepack pnpm build:mcp

FROM node:24-bookworm-slim
WORKDIR /app
COPY --from=build /app/dist/shim.js ./dist/shim.js
USER node
CMD ["node", "dist/shim.js"]
