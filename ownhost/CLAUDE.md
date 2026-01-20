# Ownhost Development Guide

Default to using Bun instead of Node.js.

- Use `bun <file>` instead of `node <file>` or `ts-node <file>`
- Use `bun test` instead of `jest` or `vitest`
- Use `bun build <file.html|file.ts|file.css>` instead of `webpack` or `esbuild`
- Use `bun install` instead of `npm install` or `yarn install` or `pnpm install`
- Use `bun run <script>` instead of `npm run <script>` or `yarn run <script>` or `pnpm run <script>`
- Use `bunx <package> <command>` instead of `npx <package> <command>`
- Bun automatically loads .env, so don't use dotenv

## Project Overview

This is a Minecraft server management system with:
- **Backend**: Elysia API framework
- **Frontend**: React 19 + React Router + TailwindCSS + DaisyUI
- **Storage**: File-based (JSON configs, no database)
- **CLI**: Commander.js with type-safe API client
- **Validation**: Zod schemas

## Backend (Elysia Framework)

Use **Elysia** for the API server. Don't use Express or Fastify.

```ts
import { Elysia, t } from "elysia";

const app = new Elysia()
  .get("/api/servers", () => {
    return { servers: [] };
  })
  .post("/api/servers/:name", ({ params, body }) => {
    return { created: params.name };
  }, {
    params: t.Object({ name: t.String() }),
    body: t.Object({ template: t.String() })
  });

export type App = typeof app;
```

### Serving Both API and Frontend

```ts
import index from "./index.html";

Bun.serve({
  routes: {
    "/api/*": (req) => app.handle(req),
    "/*": index,
  },
  development: {
    hmr: true,
    console: true,
  }
});
```

### Type-Safe API Client (Elysia Eden/Treaty)

Use `@elysiajs/eden` for type-safe API clients:

```ts
import { edenTreaty } from "@elysiajs/eden";
import type { App } from "./api";

const client = edenTreaty<App>("http://localhost:3000");

// Fully type-safe, autocomplete works
const { data, error } = await client.api.servers.get();
```

## Frontend Stack

### React Router

Using React Router DOM (v7) for routing:

```tsx
import { createBrowserRouter, RouterProvider } from "react-router-dom";

const router = createBrowserRouter([
  {
    path: "/",
    element: <MainLayout />,
    children: [
      { index: true, element: <Home /> },
      {
        path: "servers",
        element: <ServerLayout />,
        children: [
          { path: ":serverName", element: <ServerConsole /> },
          { path: ":serverName/networking", element: <ServerNetworking /> },
        ]
      }
    ]
  }
]);

createRoot(document.getElementById("root")!).render(
  <RouterProvider router={router} />
);
```

### TanStack Query

Use `@tanstack/react-query` for server state:

```tsx
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";

const queryClient = new QueryClient();

function ServerList() {
  const { data } = useQuery({
    queryKey: ["servers"],
    queryFn: async () => {
      const response = await fetch("/api/servers");
      return response.json();
    }
  });
}
```

### Styling (TailwindCSS + DaisyUI)

Using TailwindCSS v4 with DaisyUI components:

```tsx
function Button() {
  return <button className="btn btn-primary">Click me</button>;
}
```

Import CSS in your TypeScript files:
```tsx
import "./main.css";
```

## Validation with Zod

Use Zod for schema validation:

```ts
import { z } from "zod";

const ServerConfigSchema = z.object({
  javaVersion: z.union([z.literal(8), z.literal(17), z.literal(21)]),
  ram: z.string(),
  localServerPort: z.number(),
});

type ServerConfig = z.infer<typeof ServerConfigSchema>;
```

## Testing

Use `bun test` for testing with dependency injection for mocks:

```ts
import { test, expect } from "bun:test";
import { MinecraftServer } from "../src/server";

test("server starts correctly", async () => {
  const mockFs = new MockFileSystem();
  const mockSubprocess = new MockSubprocessFactory();

  const server = new MinecraftServer(
    "test-server",
    mockFs,
    mockSubprocess
  );

  const result = await server.start();
  expect(result[1]).toBeNull(); // No error
});
```

Run tests: `bun test`

## Bun-Specific Patterns

### File Operations
Prefer `Bun.file()` and `Bun.write()` over `node:fs`:
```ts
const file = Bun.file("path/to/file.txt");
const content = await file.text();
await Bun.write("path/to/file.txt", "new content");
```

### Shell Commands
Use `Bun.$` for shell commands:
```ts
await Bun.$`mkdir -p ${directory}`;
await Bun.$`cp -r ${source} ${dest}`;
```

### Process Management
Use `Bun.spawn()` for subprocesses:
```ts
const proc = Bun.spawn(["java", "-jar", "server.jar"], {
  stdout: "pipe",
  stdin: "pipe",
  cwd: "/path/to/server"
});
```

## Development Workflow

Start development server with hot reloading:
```bash
bun --hot run ./src/main.ts serve --directory ./example-ownhost
```

Build for production:
```bash
bun run build.ts
```

## Project Structure

```
/src/
  /frontend/          # React frontend
    /routes/          # Page components
    /layouts/         # Layout components
    /components/      # Shared components
    index.tsx         # Router setup
    main.css          # Tailwind styles
  api.ts              # Elysia API server
  server.ts           # MinecraftServer class
  manager.ts          # ServerManager class
  main.ts             # CLI entry point
  treaty.ts           # Type-safe API client

/tests/               # Bun tests
/example-ownhost/     # Example deployment
  /templates/         # Server templates
  /servers/           # Active servers
  /java/              # Java installations
```

## Error Handling

Use tuple returns for fallible operations:
```ts
type Fallible<T> = [T, null] | [null, string];

async function doSomething(): Promise<Fallible<Result>> {
  if (error) {
    return [null, "Error message"];
  }
  return [result, null];
}

// Usage
const [result, error] = await doSomething();
if (error) {
  console.error(error);
  return;
}
// Use result
```

## Key Conventions

1. **No Database** - Use filesystem (JSON configs) for persistence
2. **Type Safety** - End-to-end types via Elysia + Eden
3. **Dependency Injection** - Constructor injection for testability
4. **Interface-Based Design** - Abstract filesystem/subprocess for mocking
5. **Streaming** - Use ReadableStream/WritableStream for logs
6. **Factory Pattern** - For creating testable subprocesses

## Frontend

The frontend is a React 19 application using modern patterns and fully componentized architecture.

### Architecture Overview

- **State Management**: TanStack Query v5 for server state, local state for UI
- **Routing**: React Router DOM v7 with nested layouts
- **Styling**: TailwindCSS v4 + DaisyUI v5 (theme colors only)
- **Icons**: lucide-react
- **Data Layer**: Mock API with simulated delays (for development without backend)

### Directory Structure

```
/src/frontend/
  /lib/
    query-client.ts       # TanStack Query client configuration
    mock-api.ts           # Dummy API with in-memory state
    queries.ts            # Query and mutation hooks
  /components/
    stat-widgets.tsx      # RamWidget, CpuWidget, DiskWidget, PlayerCountWidget
    server-table.tsx      # ServerTable, ServerRow, StatusBadge, AddressDisplay
    modals.tsx            # CreateServerModal
    console.tsx           # ConsoleWindow, CommandInput, ServerControlButton
    server-sidebar.tsx    # ServerSidebar, ServerSidebarItem
    tabs.tsx              # TabNav, TabButton
  /layouts/
    main.tsx              # Top-level layout with navbar
    server.tsx            # Server-specific layout with sidebar, header, tabs, stats
  /routes/
    home.tsx              # Dashboard with server table
    server-console.tsx    # Console with log streaming (no-scroll layout)
    server-files.tsx      # Placeholder for file management
    server-networking.tsx # Placeholder for network settings
  index.tsx               # App entry point with QueryClientProvider
  main.css                # Tailwind imports
```

### Mock Data Layer

The `lib/mock-api.ts` file provides comprehensive dummy data for development:

- **In-memory state**: Simulates 5 servers with realistic metrics
- **Async delays**: 100-500ms delays to simulate real API calls
- **Server operations**: create, delete, start, stop, restart, sendCommand
- **Log generation**: Dynamic log entries with timestamps and levels
- **Log streaming**: Subscription-based streaming for live logs

**Key types:**
```typescript
type ServerStatus = "started" | "stopped" | "pending";

interface ServerDetails {
  name: string;
  status: ServerStatus;
  addresses: ServerAddress[];
  version: string;
  ram: { used: string; allocated: string; usedBytes: number; allocatedBytes: number };
  disk: { used: string; usedBytes: number };
  cpu: { percent: number };
  players: { current: number; max: number };
}
```

### TanStack Query Patterns

All data fetching uses custom hooks from `lib/queries.ts`:

**Query hooks:**
- `useServers()` - List of server names
- `useServerDetails(name)` - Full details for a server
- `useAllServerDetails()` - Details for all servers (for dashboard)
- `useTemplates()` - Available server templates
- `useLogs(name, lines)` - Recent log entries

**Mutation hooks:**
- `useCreateServer()` - Create new server
- `useStartServer()` - Start a server
- `useStopServer()` - Stop a server
- `useRestartServer()` - Restart a server
- `useSendCommand()` - Send command to server console

All mutations automatically invalidate relevant queries on success.

### Component Patterns

**Stat Widgets** (`components/stat-widgets.tsx`):
- `StatCard` - Generic stat display with icon
- Specialized widgets for RAM (with progress bar), players, disk, CPU
- Use DaisyUI `stat` components and `progress` bars

**Server Table** (`components/server-table.tsx`):
- DaisyUI `table table-zebra` for striped rows
- Clickable rows navigate to server console
- Address formatting: shows first address + "+n" for multiple
- Status badges: `badge-success` (started), `badge-error` (stopped), `badge-warning` (pending)

**Console** (`components/console.tsx`):
- `ConsoleWindow` - Auto-scrolls to bottom on new logs, monospace font
- `CommandInput` - Disabled when server not running
- `ServerControlButton` - State-aware (Start/Stop/Restart based on status)

**Modals** (`components/modals.tsx`):
- DaisyUI modal pattern: `modal modal-open` with `modal-box`
- Form validation with local error state
- Uses mutation hooks with loading states

### Layout System

**MainLayout** (`layouts/main.tsx`):
- DaisyUI navbar with branding
- Full viewport height container
- Outlet for child routes

**ServerLayout** (`layouts/server.tsx`):
- Flexbox: sidebar (240px) + main content (flex-1)
- Server header with name, version, control buttons
- Tab navigation (Console, Files, Networking)
- Stats row with 4 widgets
- Height-constrained: `h-[calc(100vh-64px)]` to account for navbar
- Outlet for nested routes (console, files, networking)

### Critical Implementation: No-Scroll Console

The server console page (`routes/server-console.tsx`) must fit the screen without page scrolling:

**Layout approach:**
```tsx
<div className="flex flex-col h-full">
  <ConsoleWindow logs={logs} /> {/* flex-1, overflow-y-auto */}
  <CommandInput serverName={serverName} /> {/* fixed height */}
</div>
```

**Key CSS:**
- Parent containers use `overflow-hidden` to prevent page scroll
- Console window uses `flex-1 min-h-0 overflow-y-auto` for internal scrolling
- Auto-scroll implemented with `useRef` and `useEffect`:
  ```typescript
  useEffect(() => {
    if (consoleRef.current) {
      consoleRef.current.scrollTop = consoleRef.current.scrollHeight;
    }
  }, [logs]);
  ```

### Log Streaming

Live log streaming uses a subscription pattern:

```typescript
useEffect(() => {
  if (serverName && server?.status === "started") {
    const unsubscribe = subscribeToLogs(serverName, (newLog) => {
      setLogs((prev) => [...prev, newLog]);
    });
    return unsubscribe;
  }
}, [serverName, server?.status]);
```

The mock API generates new logs every 2-5 seconds when a server is running.

### DaisyUI Theming

**IMPORTANT**: Always use DaisyUI theme colors, never raw Tailwind colors:

✅ **Correct:**
- `bg-base-100`, `bg-base-200`, `bg-base-300`
- `text-base-content`
- `bg-primary`, `text-primary-content`
- `bg-secondary`, `text-secondary-content`
- `bg-success`, `bg-warning`, `bg-error`
- `badge-success`, `badge-warning`, `badge-error`

❌ **Incorrect:**
- `bg-blue-500`, `text-red-600`, `bg-gray-100`

**DaisyUI components used:**
- `btn`, `btn-primary`, `btn-error`, `btn-success`, `btn-ghost`
- `badge`, `badge-success`, `badge-warning`, `badge-error`
- `table`, `table-zebra`
- `modal`, `modal-box`, `modal-action`
- `input`, `input-bordered`, `select`, `select-bordered`
- `tabs`, `tab`, `tab-active`
- `stat`, `stats`, `stat-horizontal`
- `progress`, `progress-primary`
- `navbar`, `menu`

### Replacing Mock API with Real API

When ready to connect to the real backend:

1. Create `lib/real-api.ts` that calls `/api/*` endpoints
2. Update imports in `lib/queries.ts` to use real API
3. Keep the same function signatures for drop-in replacement
4. Types are already compatible with backend response shapes

The mock API intentionally mirrors the expected real API structure to make this transition seamless.
