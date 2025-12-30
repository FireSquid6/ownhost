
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

This is reverse proxy server. It should be able to be run in two modes--`client` and `server`. In server mode, the server should accept TCP connections on one port, `p`, from clients. The client should specify a list of ports, and all traffic coming through the server on those ports should be forwarded back to the client. Only one client should be able to be have a port at a time. Additionally, the server should be started with a list of ports `p`

In client mode, the client connects to another server as detailed above. When connecting, the client should keep a map of ports, and forward all traffic to local processes to expose them through the reverse proxy.

Use the `server` directory for server mode code, the `client` directory for client mode code, and the `shared` directory for shared code. The server and client should each have different entrypoints as well. 
