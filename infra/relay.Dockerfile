# Build context is the repository root.
FROM oven/bun:1.4.5-slim
WORKDIR /app
COPY package.json bun.lock ./
COPY packages ./packages
RUN bun install --production --frozen-lockfile --ignore-scripts
COPY --chmod=0755 infra/relay-entrypoint.sh /usr/local/bin/relay-entrypoint
EXPOSE 2222 25565
ENTRYPOINT ["relay-entrypoint"]
