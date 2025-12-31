
Default to using Bun instead of Node.js.

- Use `bun <file>` instead of `node <file>` or `ts-node <file>`
- Use `bun test` instead of `jest` or `vitest`
- Use `bun build <file.html|file.ts|file.css>` instead of `webpack` or `esbuild`
- Use `bun install` instead of `npm install` or `yarn install` or `pnpm install`
- Use `bun run <script>` instead of `npm run <script>` or `yarn run <script>` or `pnpm run <script>`
- Bun automatically loads .env, so don't use dotenv.

## APIs

- `Bun.serve()` supports WebSockets, HTTPS, and routes. Don't use `express`.
- `bun:sqlite` for SQLite. Don't use `better-sqlite3`.
- `Bun.redis` for Redis. Don't use `ioredis`.
- `Bun.sql` for Postgres. Don't use `pg` or `postgres.js`.
- `WebSocket` is built-in. Don't use `ws`.
- Prefer `Bun.file` over `node:fs`'s readFile/writeFile
- Bun.$`ls` instead of execa.

## Testing

Use `bun test` to run tests.

```ts#index.test.ts
import { test, expect } from "bun:test";

test("hello world", () => {
  expect(1).toBe(1);
});
```

# Instructions

This is a reverse proxy service that allows a server to be run on a public IP and a client to be run behind a firewall. 

The server code should be written in the `server` directory and should be started with two options: `proxyPort` and `controlPort`. All TCP traffic that goes through the `proxyPort` should be forwarded to a client which connects to the `controlPort`

The client code should be written in the `client` directory and take in three options: `localPort`, `remoteAddress`, and `removePort`. All TCP traffic that goes comes in through the connected proxy should be forwarded to the process that runs on the `localPort`. From the process running on the `localPort`'s view, it's simply exposed to the wider internet.

You will likely need to develop some sort of intermediate protocol to support this. Make sure the protocol is efficient and fast. Put shared code for the protocol in the `protocol` directory.
