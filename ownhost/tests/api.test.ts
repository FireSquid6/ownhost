import { test, expect, beforeAll, afterAll } from "bun:test";
import { MockFileSystem, MockSubprocessFactory } from "./mocks";
import { ServerManager } from "../src/manager";
import { startApp } from "../src/api";
import { getTreaty } from "../src/treaty";
import { writeConfig } from "../src/config";

let fs: MockFileSystem;
let subprocessFactory: MockSubprocessFactory;
let manager: ServerManager;
let port: number;
let api: ReturnType<typeof getTreaty>;

beforeAll(() => {
  // Setup mock filesystem
  fs = new MockFileSystem();
  subprocessFactory = new MockSubprocessFactory();

  // Create directory structure
  fs.createDirectory("/templates", { recursive: true });
  fs.createDirectory("/java", { recursive: true });
  fs.createDirectory("/servers", { recursive: true });

  // Create a template
  fs.createDirectory("/templates/vanilla", { recursive: true });
  fs.addFile("/templates/vanilla/server.jar", "mock jar content");
  writeConfig(fs, "/templates/vanilla", { javaVersion: 17, ram: "4G" });

  // Create an existing server
  fs.createDirectory("/servers/test-server", { recursive: true });
  fs.addFile("/servers/test-server/server.jar", "mock jar content");
  fs.addFile("/servers/test-server/java", "");
  writeConfig(fs, "/servers/test-server", { javaVersion: 17, ram: "8G" });

  // Initialize manager
  manager = new ServerManager(fs, true, subprocessFactory);

  // Start API on random port
  port = 3000 + Math.floor(Math.random() * 1000);
  startApp(manager, port);

  // Create treaty client
  api = getTreaty(`http://localhost:${port}`);

  // Give server time to start
  return new Promise((resolve) => setTimeout(resolve, 100));
});

test("GET /servers - lists all servers", async () => {
  const response = await api.servers.get();

  expect(response.data).toBeDefined();
  expect(response.data?.servers).toContain("test-server");
});

test("POST /servers/:name/start - starts a server", async () => {
  subprocessFactory.clear();

  const response = await api.servers({ name: "test-server" }).start.post();

  expect(response.data).toBeDefined();
  expect(response.data?.success).toBe(true);
  expect(subprocessFactory.spawned.length).toBe(1);

  // Stop the server for cleanup
  const mockProc = subprocessFactory.getLastSpawned();
  setTimeout(() => mockProc?.exit(0), 50);
  await api.servers({ name: "test-server" }).stop.post();
});

test("POST /servers/:name/start - fails if server doesn't exist", async () => {
  const response = await api.servers({ name: "nonexistent" }).start.post();

  expect(response.data).toBeDefined();
  expect(response.data?.success).toBe(false);
  expect(response.data?.error).toContain("not found");
});

test("POST /servers/:name/command - sends command to server", async () => {
  // Start the server first
  subprocessFactory.clear();
  await api.servers({ name: "test-server" }).start.post();

  const response = await api.servers({ name: "test-server" }).command.post({
    command: "say Hello World",
  });

  expect(response.data).toBeDefined();
  expect(response.data?.success).toBe(true);

  const mockProc = subprocessFactory.getLastSpawned();
  expect(mockProc?.commands).toContain("say Hello World");

  // Cleanup
  setTimeout(() => mockProc?.exit(0), 50);
  await api.servers({ name: "test-server" }).stop.post();
});

test("POST /servers/:name/command - fails if server not running", async () => {
  // Ensure server is stopped
  subprocessFactory.clear();

  const response = await api.servers({ name: "test-server" }).command.post({
    command: "say Hello",
  });

  expect(response.data).toBeDefined();
  expect(response.data?.success).toBe(false);
  expect(response.data?.error).toContain("not running");
});

test("GET /servers/:name/logs - gets recent logs", async () => {
  // Start server
  subprocessFactory.clear();
  await api.servers({ name: "test-server" }).start.post();

  const mockProc = subprocessFactory.getLastSpawned();

  // Wait a moment for the log capture to start
  await new Promise((resolve) => setTimeout(resolve, 50));

  mockProc?.writeStdout("Server started\n");
  mockProc?.writeStdout("World loaded\n");

  // Wait for logs to be captured
  await new Promise((resolve) => setTimeout(resolve, 150));

  const response = await api.servers({ name: "test-server" }).logs.get({
    query: { lines: "10" },
  });

  expect(response.data).toBeDefined();
  expect(response.data?.success).toBe(true);
  expect(response.data?.logs).toContain("Server started");
  expect(response.data?.logs).toContain("World loaded");

  // Cleanup
  setTimeout(() => mockProc?.exit(0), 50);
  await api.servers({ name: "test-server" }).stop.post();
});

test("GET /servers/:name/logs - fails if server doesn't exist", async () => {
  const response = await api.servers({ name: "nonexistent" }).logs.get();

  expect(response.data).toBeDefined();
  expect(response.data?.success).toBe(false);
  expect(response.data?.error).toContain("not found");
});

test("POST /servers/:name/stop - stops a running server", async () => {
  // Start server first
  subprocessFactory.clear();
  await api.servers({ name: "test-server" }).start.post();

  const mockProc = subprocessFactory.getLastSpawned();

  // Schedule exit so stop doesn't timeout
  setTimeout(() => mockProc?.exit(0), 50);

  const response = await api.servers({ name: "test-server" }).stop.post();

  expect(response.data).toBeDefined();
  expect(response.data?.success).toBe(true);
});

test("POST /servers/:name/stop - fails if server not running", async () => {
  subprocessFactory.clear();

  const response = await api.servers({ name: "test-server" }).stop.post();

  expect(response.data).toBeDefined();
  expect(response.data?.success).toBe(false);
  expect(response.data?.error).toContain("not running");
});

test("POST /servers/:name/restart - restarts a server", async () => {
  // Start server first
  subprocessFactory.clear();
  await api.servers({ name: "test-server" }).start.post();

  const mockProc = subprocessFactory.getLastSpawned();

  // Schedule exit so restart doesn't timeout
  setTimeout(() => mockProc?.exit(0), 50);

  const response = await api.servers({ name: "test-server" }).restart.post();

  expect(response.data).toBeDefined();
  expect(response.data?.success).toBe(true);

  // Should have spawned 2 processes (original + restarted)
  expect(subprocessFactory.spawned.length).toBe(2);
});

test("POST /servers/:name/restart - fails if server not running", async () => {
  // First ensure server is fully stopped
  const stopResponse = await api.servers({ name: "test-server" }).stop.post();

  // If it was running, wait for it to fully stop
  if (stopResponse.data?.success) {
    const mockProc = subprocessFactory.getLastSpawned();
    if (mockProc) {
      mockProc.exit(0);
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }

  subprocessFactory.clear();

  const response = await api.servers({ name: "test-server" }).restart.post();

  expect(response.data).toBeDefined();
  expect(response.data?.success).toBe(false);
  expect(response.data?.error).toContain("not running");
}, 2000);

test("GET /servers/:name/logs/stream - streams logs with SSE", async () => {
  // Start server
  subprocessFactory.clear();
  await api.servers({ name: "test-server" }).start.post();

  const mockProc = subprocessFactory.getLastSpawned();

  // Wait for log capture to start
  await new Promise((resolve) => setTimeout(resolve, 50));

  // Write some logs BEFORE starting to read
  mockProc?.writeStdout("Test log line 1\n");
  mockProc?.writeStdout("Test log line 2\n");

  // Small delay to ensure logs are in the stream
  await new Promise((resolve) => setTimeout(resolve, 10));

  // Make a raw fetch request for SSE streaming
  const response = await fetch(
    `http://localhost:${port}/servers/test-server/logs/stream`
  );

  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("text/event-stream");

  // Read a bit of the stream
  const reader = response.body?.getReader();
  const decoder = new TextDecoder();

  if (reader) {
    const { value } = await reader.read();
    const text = decoder.decode(value);

    expect(text).toContain("data:");
    expect(text).toContain("Test log line 1");

    reader.cancel();
  }

  // Cleanup
  setTimeout(() => mockProc?.exit(0), 50);
  await api.servers({ name: "test-server" }).stop.post();
}, 10000); // Increase timeout

test("GET /servers/:name/logs/stream - fails if server not running", async () => {
  subprocessFactory.clear();

  const response = await fetch(
    `http://localhost:${port}/servers/nonexistent/logs/stream`
  );

  expect(response.status).toBe(404);
  const data = await response.json();
  expect(data.error).toContain("not found");
});
