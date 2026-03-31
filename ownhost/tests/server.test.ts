import { test, expect } from "bun:test";
import { MinecraftServer } from "../src/server";
import { MockFileSystem, MockSubprocessFactory } from "./mocks";
import { writeConfig } from "../src/config";

test("startServer spawns subprocess with correct arguments", () => {
  const fs = new MockFileSystem();
  const subprocessFactory = new MockSubprocessFactory();

  // Setup filesystem
  fs.addFile("./java", "");
  fs.addFile("server.jar", "");
  writeConfig(fs, ".", { javaVersion: 17, ram: "8G", localServerPort: 25565, proxies: [] });

  const server = new MinecraftServer({ filesystem: fs, javaVersion: 17, subprocessFactory });

  const [, err] = server.startServer();

  expect(err).toBeNull();
  expect(subprocessFactory.lastSpawnedCmd).toEqual([
    "./java",
    "-Xmx8G",
    "-jar",
    "server.jar",
    "nogui",
  ]);
  expect(subprocessFactory.lastSpawnedOptions?.cwd).toBe("/");
});

test("startServer fails if already running", () => {
  const fs = new MockFileSystem();
  const subprocessFactory = new MockSubprocessFactory();

  fs.addFile("./java", "");
  fs.addFile("server.jar", "");
  writeConfig(fs, ".", { javaVersion: 17, ram: "8G", localServerPort: 25565, proxies: [] });

  const server = new MinecraftServer({ filesystem: fs, javaVersion: 17, subprocessFactory });

  server.startServer();
  const [, err] = server.startServer();

  expect(err).toBe("Server is currently running");
});

test("stopServer kills process with SIGINT and waits for exit", async () => {
  const fs = new MockFileSystem();
  const subprocessFactory = new MockSubprocessFactory();

  fs.addFile("./java", "");
  fs.addFile("server.jar", "");
  writeConfig(fs, ".", { javaVersion: 17, ram: "8G", localServerPort: 25565, proxies: [] });

  const server = new MinecraftServer({ filesystem: fs, javaVersion: 17, subprocessFactory });
  server.startServer();

  const mockProc = subprocessFactory.getLastSpawned();
  expect(mockProc).not.toBeNull();

  const [, err] = await server.stopServer();

  expect(err).toBeNull();
});

test("stopServer fails if not running", async () => {
  const fs = new MockFileSystem();
  const subprocessFactory = new MockSubprocessFactory();

  const server = new MinecraftServer({ filesystem: fs, javaVersion: 17, subprocessFactory });

  const [, err] = await server.stopServer();

  expect(err).toBe("Server is not running");
});

test("getLogs returns buffered log lines", async () => {
  const fs = new MockFileSystem();
  const subprocessFactory = new MockSubprocessFactory();

  fs.addFile("./java", "");
  fs.addFile("server.jar", "");
  writeConfig(fs, ".", { javaVersion: 17, ram: "8G", localServerPort: 25565, proxies: [] });

  const server = new MinecraftServer({ filesystem: fs, javaVersion: 17, subprocessFactory });
  server.startServer();

  const mockProc = subprocessFactory.getLastSpawned();

  // Write some log lines
  mockProc!.writeStdout("Starting server\n");
  mockProc!.writeStdout("Server started\n");

  // Wait for logs to be captured
  await new Promise(resolve => setTimeout(resolve, 100));

  const logs = server.getLogs(10);
  expect(logs).toContain("Starting server");
  expect(logs).toContain("Server started");
});

test("getLogs returns empty array when n <= 0", () => {
  const fs = new MockFileSystem();
  const server = new MinecraftServer({ filesystem: fs, javaVersion: 17, subprocessFactory: new MockSubprocessFactory() });

  expect(server.getLogs(0)).toEqual([]);
  expect(server.getLogs(-5)).toEqual([]);
});

test("getLogs returns all logs when n >= buffer length", async () => {
  const fs = new MockFileSystem();
  const subprocessFactory = new MockSubprocessFactory();

  fs.addFile("./java", "");
  fs.addFile("server.jar", "");
  writeConfig(fs, ".", { javaVersion: 17, ram: "8G", localServerPort: 25565, proxies: [] });

  const server = new MinecraftServer({ filesystem: fs, javaVersion: 17, subprocessFactory });
  server.startServer();

  const mockProc = subprocessFactory.getLastSpawned();

  // Write some log lines
  mockProc!.writeStdout("Line 1\n");
  mockProc!.writeStdout("Line 2\n");
  mockProc!.writeStdout("Line 3\n");

  // Wait for logs to be captured
  await new Promise(resolve => setTimeout(resolve, 100));

  const logs = server.getLogs(1000);
  expect(logs.length).toBe(3);
});

test("sendCommand writes to stdin", async () => {
  const fs = new MockFileSystem();
  const subprocessFactory = new MockSubprocessFactory();

  fs.addFile("./java", "");
  fs.addFile("server.jar", "");
  writeConfig(fs, ".", { javaVersion: 17, ram: "8G", localServerPort: 25565, proxies: [] });

  const server = new MinecraftServer({ filesystem: fs, javaVersion: 17, subprocessFactory });
  server.startServer();

  const mockProc = subprocessFactory.getLastSpawned();

  await server.sendCommand("say Hello");

  expect(mockProc!.commands).toContain("say Hello");
});

test("sendCommand fails if not running", async () => {
  const fs = new MockFileSystem();
  const server = new MinecraftServer({ filesystem: fs, javaVersion: 17, subprocessFactory: new MockSubprocessFactory() });

  const [, err] = await server.sendCommand("say Hello");

  expect(err).toBe("Server is not running");
});

test("verifyIntegrity checks for java executable", () => {
  const fs = new MockFileSystem();
  const server = new MinecraftServer({ filesystem: fs, javaVersion: 17, subprocessFactory: new MockSubprocessFactory() });

  const [, err] = server.verifyIntegrity();
  expect(err).toBe("No java executable file");
});

test("verifyIntegrity checks for server.jar", () => {
  const fs = new MockFileSystem();
  const server = new MinecraftServer({ filesystem: fs, javaVersion: 17, subprocessFactory: new MockSubprocessFactory() });

  fs.addFile("./java", "");
  const [, err] = server.verifyIntegrity();
  expect(err).toBe("No server.jar file");
});

test("verifyIntegrity succeeds when all files exist", () => {
  const fs = new MockFileSystem();
  const server = new MinecraftServer({ filesystem: fs, javaVersion: 17, subprocessFactory: new MockSubprocessFactory() });

  fs.addFile("./java", "");
  fs.addFile("server.jar", "");
  const [, err] = server.verifyIntegrity();
  expect(err).toBeNull();
});

test("startServer fails when config cannot be read", () => {
  const fs = new MockFileSystem();
  const subprocessFactory = new MockSubprocessFactory();

  fs.addFile("./java", "");
  fs.addFile("server.jar", "");
  // No config file created

  const server = new MinecraftServer({ filesystem: fs, javaVersion: 17, subprocessFactory });

  const [, err] = server.startServer();

  expect(err).toContain("Failed to read config");
});

test("streamLogs returns null when not running", () => {
  const fs = new MockFileSystem();
  const server = new MinecraftServer({ filesystem: fs, javaVersion: 17, subprocessFactory: new MockSubprocessFactory() });

  expect(server.streamLogs()).toBeNull();
});

test("streamLogs returns stdout stream when running", () => {
  const fs = new MockFileSystem();
  const subprocessFactory = new MockSubprocessFactory();

  fs.addFile("./java", "");
  fs.addFile("server.jar", "");
  writeConfig(fs, ".", { javaVersion: 17, ram: "8G", localServerPort: 25565, proxies: [] });

  const server = new MinecraftServer({ filesystem: fs, javaVersion: 17, subprocessFactory });
  server.startServer();

  const stream = server.streamLogs();
  expect(stream).not.toBeNull();
  expect(stream).toBeInstanceOf(ReadableStream);
});
