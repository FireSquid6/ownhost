FROM oven/bun:1-alpine

WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY . .

ENV CONTROL_PORT=8081
ENV ALLOWED_PORTS=8000-9000
ENV AUTH_TOKEN=""

EXPOSE ${CONTROL_PORT}
EXPOSE 8000-9000

CMD [ "sh", "-c", "bun server/main.ts --controlPort ${CONTROL_PORT} --allowedPorts ${ALLOWED_PORTS} ${AUTH_TOKEN:+--authToken ${AUTH_TOKEN}}" ]
