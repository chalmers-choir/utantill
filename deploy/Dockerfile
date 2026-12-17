FROM oven/bun:1.4.5-slim AS build
WORKDIR /app
COPY package.json bun.lock ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/core/package.json packages/core/
RUN --mount=type=cache,target=/root/.bun/install/cache bun install --frozen-lockfile --network-concurrency 8
COPY . .
RUN bun run build

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/apps/api/dist/server.mjs ./
COPY --from=build /app/apps/web/dist ./apps/web/dist
# Applied by server.mjs on startup.
COPY --from=build /app/apps/api/drizzle ./drizzle
RUN mkdir -p /app/.data/blobs && chown -R node /app/.data
USER node
EXPOSE 4174
CMD ["node", "server.mjs"]
