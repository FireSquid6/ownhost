# Build context is the repository root: the docs build copies the installers from scripts/.
FROM node:24-bookworm-slim AS build
ENV NEXT_TELEMETRY_DISABLED=1 ASTRO_TELEMETRY_DISABLED=1
WORKDIR /src/cloud
COPY cloud/package.json cloud/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY scripts/install.sh scripts/install-proxy.sh /src/scripts/
COPY cloud ./
RUN npm run build && rm -rf .next/cache && npm prune --omit=dev --no-audit --no-fund

FROM node:24-bookworm-slim
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
COPY --from=build /src/cloud/package.json /src/cloud/next.config.ts ./
COPY --from=build /src/cloud/node_modules ./node_modules
COPY --from=build /src/cloud/public ./public
COPY --from=build /src/cloud/drizzle ./drizzle
COPY --from=build /src/cloud/scripts/migrate.mjs ./scripts/migrate.mjs
COPY --from=build --chown=node:node /src/cloud/.next ./.next
USER node
EXPOSE 3000
CMD ["node_modules/.bin/next", "start", "--hostname", "0.0.0.0", "--port", "3000"]
