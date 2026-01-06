
# Proxyctrl

A proxy control service built with Bun, Elysia, and Drizzle ORM.

## Setup

1. Copy the example environment file and configure it:
```bash
cp .env.example .env
```

2. Set your `DATABASE_URL` in `.env` to point to your Postgres database.

3. Install dependencies:
```bash
bun install
```

## Development

Run the development server:
```bash
bun run dev
```

Or with a custom port:
```bash
bun run src/main.ts --port 8080
```

## Database Management

### Development Database

Push schema changes to your development database:
```bash
drizzle-kit push --config=drizzle-dev.config.ts
```

Generate migrations:
```bash
drizzle-kit generate --config=drizzle-dev.config.ts
```

### Test Database

The test database runs in Docker and is automatically managed by the test scripts.

Start the test database manually:
```bash
bun run db:test:up
```

Push schema to test database:
```bash
bun run db:test:push
```

Stop and remove test database:
```bash
bun run db:test:down
```

## Testing

Run all e2e tests (automatically manages Docker database):
```bash
bun run test:e2e
```

Run tests with database already running:
```bash
bun run db:test:up
bun run db:test:push
bun run test
```

The test database:
- Runs on port 5433 (to avoid conflicts with development)
- Uses in-memory storage (tmpfs) for speed
- Is automatically cleaned between tests
- Credentials: `test/test` on database `proxyctrl_test`

## Writing Tests

Tests are located in `tests/` directory. Import the setup file to enable automatic cleanup:

```typescript
import { describe, test, expect } from "bun:test";
import { db } from "../src/db";
import { createTestUser } from "./helpers";
import "./setup"; // Enables automatic cleanup

describe("My feature", () => {
  test("does something", async () => {
    const user = await createTestUser({ email: "test@example.com" });
    // Your test code
  });
});
```

Helper functions available in `tests/helpers.ts`:
- `createTestUser()` - Create a test user
- `createTestSession()` - Create a test session
- `createTestProxy()` - Create a test proxy

## Project Structure

- `src/main.ts` - Application entry point
- `src/api/` - API routes and handlers
- `src/db/` - Database configuration and schema
- `tests/` - E2e tests and test utilities
- `drizzle-dev.config.ts` - Drizzle config for development
- `drizzle-test.config.ts` - Drizzle config for testing
- `docker-compose.test.yml` - Test database configuration

