import { test, expect, beforeAll } from "bun:test";
import { MockFileSystem, MockSubprocessFactory } from "./mocks";
import { ServerManager } from "../src/manager";
import { startApp, covenantServer } from "../src/api";
import { CovenantClient } from "@covenant-rpc/client";
import { httpClientToServer } from "@covenant-rpc/client/interfaces/http";
import { emptyClientToSidekick } from "@covenant-rpc/client/interfaces/empty";
import { covenant } from "../src/covenant";
import { writeConfig } from "../src/config";

function createClient(port: number) {
  return new CovenantClient(covenant, {
    serverConnection: httpClientToServer(`http://localhost:${port}/api/covenant`, {}),
    sidekickConnection: emptyClientToSidekick(),
  });
}

let fs: MockFileSystem;
let subprocessFactory: MockSubprocessFactory;
let manager: ServerManager;
let port: number;
let client!: ReturnType<typeof createClient>;

beforeAll(() => {
  fs = new MockFileSystem();
  subprocessFactory = new MockSubprocessFactory();

  fs.createDirectory("/templates", { recursive: true });
  fs.createDirectory("/java", { recursive: true });
  fs.createDirectory("/servers", { recursive: true });

  fs.createDirectory("/templates/vanilla", { recursive: true });
  fs.addFile("/templates/vanilla/server.jar", "mock jar content");
  writeConfig(fs, "/templates/vanilla", {
    javaVersion: 17,
    ram: "4G",
    localServerPort: 25565,
    proxies: [],
  });

  fs.createDirectory("/servers/test-server", { recursive: true });
  fs.addFile("/servers/test-server/server.jar", "mock jar content");
  fs.addFile("/servers/test-server/java", "");
  writeConfig(fs, "/servers/test-server", {
    javaVersion: 17,
    ram: "8G",
    localServerPort: 25565,
    proxies: [],
  });

  manager = new ServerManager(fs, true, subprocessFactory);

  port = 3000 + Math.floor(Math.random() * 1000);
  startApp(manager, port);

  client = createClient(port);

  return new Promise((resolve) => setTimeout(resolve, 100));
});

test("getServers - lists all servers", async () => {
  const result = await client.query("getServers", null);

  expect(result.success).toBe(true);
  if (result.success) {
    expect(result.data.servers).toContain("test-server");
  }
});

test("startServer - starts a server", async () => {
  subprocessFactory.clear();

  const result = await client.mutate("startServer", { name: "test-server" });

  expect(result.success).toBe(true);
  expect(subprocessFactory.spawned.length).toBe(1);

  const mockProc = subprocessFactory.getLastSpawned();
  setTimeout(() => mockProc?.exit(0), 50);
  await client.mutate("stopServer", { name: "test-server" });
});

test("startServer - fails if server doesn't exist", async () => {
  const result = await client.mutate("startServer", { name: "nonexistent" });

  expect(result.success).toBe(false);
  if (!result.success) {
    expect(result.error.message).toContain("not found");
  }
});

test("sendCommand - sends command to server", async () => {
  subprocessFactory.clear();
  await client.mutate("startServer", { name: "test-server" });

  const result = await client.mutate("sendCommand", {
    name: "test-server",
    command: "say Hello World",
  });

  expect(result.success).toBe(true);

  const mockProc = subprocessFactory.getLastSpawned();
  expect(mockProc?.commands).toContain("say Hello World");

  setTimeout(() => mockProc?.exit(0), 50);
  await client.mutate("stopServer", { name: "test-server" });
});

test("sendCommand - fails if server not running", async () => {
  subprocessFactory.clear();

  const result = await client.mutate("sendCommand", {
    name: "test-server",
    command: "say Hello",
  });

  expect(result.success).toBe(false);
  if (!result.success) {
    expect(result.error.message).toContain("not running");
  }
});

test("getLogs - gets recent logs", async () => {
  subprocessFactory.clear();
  await client.mutate("startServer", { name: "test-server" });

  const mockProc = subprocessFactory.getLastSpawned();

  await new Promise((resolve) => setTimeout(resolve, 50));

  mockProc?.writeStdout("Server started\n");
  mockProc?.writeStdout("World loaded\n");

  await new Promise((resolve) => setTimeout(resolve, 150));

  const result = await client.query("getLogs", { name: "test-server", lines: 10 });

  expect(result.success).toBe(true);
  if (result.success) {
    expect(result.data.logs).toContain("Server started");
    expect(result.data.logs).toContain("World loaded");
  }

  setTimeout(() => mockProc?.exit(0), 50);
  await client.mutate("stopServer", { name: "test-server" });
});

test("getLogs - fails if server doesn't exist", async () => {
  const result = await client.query("getLogs", { name: "nonexistent" });

  expect(result.success).toBe(false);
  if (!result.success) {
    expect(result.error.message).toContain("not found");
  }
});

test("stopServer - stops a running server", async () => {
  subprocessFactory.clear();
  await client.mutate("startServer", { name: "test-server" });

  const mockProc = subprocessFactory.getLastSpawned();
  setTimeout(() => mockProc?.exit(0), 50);

  const result = await client.mutate("stopServer", { name: "test-server" });

  expect(result.success).toBe(true);
});

test("stopServer - fails if server not running", async () => {
  subprocessFactory.clear();

  const result = await client.mutate("stopServer", { name: "test-server" });

  expect(result.success).toBe(false);
  if (!result.success) {
    expect(result.error.message).toContain("not running");
  }
});

test("restartServer - restarts a server", async () => {
  subprocessFactory.clear();
  await client.mutate("startServer", { name: "test-server" });

  const mockProc = subprocessFactory.getLastSpawned();
  setTimeout(() => mockProc?.exit(0), 50);

  const result = await client.mutate("restartServer", { name: "test-server" });

  expect(result.success).toBe(true);
  expect(subprocessFactory.spawned.length).toBe(2);
});

test("restartServer - fails if server not running", async () => {
  const stopResult = await client.mutate("stopServer", { name: "test-server" });
  if (stopResult.success) {
    const mockProc = subprocessFactory.getLastSpawned();
    if (mockProc) mockProc.exit(0);
    await new Promise((resolve) => setTimeout(resolve, 200));
  }

  subprocessFactory.clear();

  const result = await client.mutate("restartServer", { name: "test-server" });

  expect(result.success).toBe(false);
  if (!result.success) {
    expect(result.error.message).toContain("not running");
  }
}, 2000);
