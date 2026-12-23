# syntax=docker/dockerfile:1
#
# The Utantill release image. Build it from the repository root:
#   docker build -f deploy/Dockerfile .
#       bun server.mjs         (the web app and API on port 4174; the default command)
#       bun run db:migrate     (applies pending migrations, seeds the example song into an empty
#                               library and exits; run it before starting a new release)
#       bun run db:seed:demo   (the same; the name shared dev uses for every app's demo data)

FROM oven/bun:1.4.5-slim AS build
WORKDIR /app
COPY package.json bun.lock ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/core/package.json packages/core/
RUN --mount=type=cache,target=/root/.bun/install/cache bun install --frozen-lockfile --network-concurrency 8
COPY . .
RUN bun run build && bun build cli.ts --target=bun --outfile=cli.mjs

FROM oven/bun:1.4.5-slim
WORKDIR /app
# The release's version (the shared release workflow passes it), reported on /api/health.
ARG APP_VERSION=dev
ENV NODE_ENV=production \
    UTANTILL_MIGRATIONS=/app/drizzle \
    APP_VERSION=${APP_VERSION}
COPY <<'JSON' package.json
{ "private": true, "scripts": { "db:migrate": "bun migrate.mjs", "db:seed:demo": "bun migrate.mjs" } }
JSON
COPY --from=build /app/apps/api/dist/server.mjs /app/apps/api/dist/migrate.mjs ./
COPY --from=build /app/apps/web/dist ./apps/web/dist
COPY --from=build /app/apps/api/drizzle ./drizzle
COPY --from=build /app/cli.mjs ./cli.ts
# Bind runtime reporting to this image even if Compose overrides APP_VERSION.
RUN printf '%s\n' "$APP_VERSION" > /app/build-version.txt
USER bun
ENTRYPOINT ["sh", "-ec", "APP_VERSION=$(cat /app/build-version.txt); export APP_VERSION; exec \"$@\"", "release"]
EXPOSE 4174
HEALTHCHECK --interval=10s --timeout=5s --start-period=30s --retries=5 \
  CMD ["bun", "-e", "const { PORT, API_PORT } = process.env; const r = await fetch(`http://127.0.0.1:${PORT || API_PORT || 4174}/api/health`); process.exit(r.ok ? 0 : 1)"]
CMD ["bun", "server.mjs"]
