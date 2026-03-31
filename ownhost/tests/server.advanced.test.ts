import { test, expect } from "bun:test";
import { MinecraftServer } from "../src/server";
import { MockFileSystem, MockSubprocessFactory } from "./mocks";
import { writeConfig } from "../src/config";

test("restartServer stops and starts the server", async () => {
  const fs = new MockFileSystem();
  const subprocessFactory = new MockSubprocessFactory();

  fs.addFile("./java", "");
  fs.addFile("server.jar", "");
  writeConfig(fs, ".", { javaVersion: 17, ram: "8G", localServerPort: 25565, proxies: [] });

  const server = new MinecraftServer({ filesystem: fs, javaVersion: 17, subprocessFactory });
  server.startServer();

  const firstProc = subprocessFactory.getLastSpawned();
  expect(firstProc).not.toBeNull();

  // Exit the first process after a delay
  setTimeout(() => firstProc!.exit(0), 100);

  const [, err] = await server.restartServer();

  expect(err).toBeNull();
  expect(subprocessFactory.spawned.length).toBe(2);
  // SIGINT is used to stop the server, not a "stop" command
});

test("restartServer fails if not running", async () => {
  const fs = new MockFileSystem();
  const server = new MinecraftServer({ filesystem: fs, javaVersion: 17, subprocessFactory: new MockSubprocessFactory() });

  const [, err] = await server.restartServer();

  expect(err).toBe("Server is not running");
});

test("restartServer fails if stop fails", async () => {
  const fs = new MockFileSystem();
  const subprocessFactory = new MockSubprocessFactory();

  fs.addFile("./java", "");
  fs.addFile("server.jar", "");
  writeConfig(fs, ".", { javaVersion: 17, ram: "8G", localServerPort: 25565, proxies: [] });

  const server = new MinecraftServer({ filesystem: fs, javaVersion: 17, subprocessFactory, stopTimeoutMs: 1000 }); // 1 second timeout
  server.startServer();

  const mockProc = subprocessFactory.getLastSpawned();
  // Disable auto-exit to simulate a hung process
  mockProc!.disableAutoExit();

  // Don't exit the process - this will cause a timeout
  const [, err] = await server.restartServer();

  expect(err).toContain("Failed to stop server");
}, 2000); // Set timeout to 2 seconds to allow the 1-second stopServer timeout to trigger

test("log buffer maintains circular buffer with max 10000 lines", async () => {
  const fs = new MockFileSystem();
  const subprocessFactory = new MockSubprocessFactory();

  fs.addFile("./java", "");
  fs.addFile("server.jar", "");
  writeConfig(fs, ".", { javaVersion: 17, ram: "8G", localServerPort: 25565, proxies: [] });

  const server = new MinecraftServer({ filesystem: fs, javaVersion: 17, subprocessFactory });
  server.startServer();

  const mockProc = subprocessFactory.getLastSpawned();

  // Write more than 10000 lines
  for (let i = 0; i < 10100; i++) {
    mockProc!.writeStdout(`Line ${i}\n`);
  }

  // Wait for logs to be captured
  await new Promise(resolve => setTimeout(resolve, 200));

  const logs = server.getLogs(20000);

  // Should have exactly 10000 lines (circular buffer limit)
  expect(logs.length).toBe(10000);

  // Should contain the most recent lines (10100-10099...to...10100-99=10001)
  expect(logs).toContain("Line 10099");

  // Should NOT contain the oldest lines
  expect(logs).not.toContain("Line 0");
  expect(logs).not.toContain("Line 50");
});

test("log buffer handles empty lines correctly", async () => {
  const fs = new MockFileSystem();
  const subprocessFactory = new MockSubprocessFactory();

  fs.addFile("./java", "");
  fs.addFile("server.jar", "");
  writeConfig(fs, ".", { javaVersion: 17, ram: "8G", localServerPort: 25565, proxies: [] });

  const server = new MinecraftServer({ filesystem: fs, javaVersion: 17, subprocessFactory });
  server.startServer();

  const mockProc = subprocessFactory.getLastSpawned();

  // Write lines with empty ones
  mockProc!.writeStdout("Line 1\n");
  mockProc!.writeStdout("\n");
  mockProc!.writeStdout("\n");
  mockProc!.writeStdout("Line 2\n");
  mockProc!.writeStdout("   \n");
  mockProc!.writeStdout("Line 3\n");

  // Wait for logs to be captured
  await new Promise(resolve => setTimeout(resolve, 100));

  const logs = server.getLogs(10);

  // Empty lines should be skipped
  expect(logs.length).toBe(3);
  expect(logs).toContain("Line 1");
  expect(logs).toContain("Line 2");
  expect(logs).toContain("Line 3");
});

test("stopServer timeout when process doesn't exit", async () => {
  const fs = new MockFileSystem();
  const subprocessFactory = new MockSubprocessFactory();

  fs.addFile("./java", "");
  fs.addFile("server.jar", "");
  writeConfig(fs, ".", { javaVersion: 17, ram: "8G", localServerPort: 25565, proxies: [] });

  const server = new MinecraftServer({ filesystem: fs, javaVersion: 17, subprocessFactory, stopTimeoutMs: 1000 }); // 1 second timeout
  server.startServer();

  const mockProc = subprocessFactory.getLastSpawned();
  // Disable auto-exit to simulate a hung process
  mockProc!.disableAutoExit();

  // Don't exit the process - this will cause a timeout
  const [, err] = await server.stopServer();

  expect(err).toContain("Failed to stop server");
  expect(err).toContain("Timeout");
}, 2000); // Set timeout to 2 seconds to allow the 1-second stopServer timeout to trigger

test("stopServer clears log buffer", async () => {
  const fs = new MockFileSystem();
  const subprocessFactory = new MockSubprocessFactory();

  fs.addFile("./java", "");
  fs.addFile("server.jar", "");
  writeConfig(fs, ".", { javaVersion: 17, ram: "8G", localServerPort: 25565, proxies: [] });

  const server = new MinecraftServer({ filesystem: fs, javaVersion: 17, subprocessFactory });
  server.startServer();

  const mockProc = subprocessFactory.getLastSpawned();

  // Write some logs
  mockProc!.writeStdout("Line 1\n");
  mockProc!.writeStdout("Line 2\n");

  await new Promise(resolve => setTimeout(resolve, 100));

  // Verify logs exist
  expect(server.getLogs(10).length).toBeGreaterThan(0);

  // Stop the server
  setTimeout(() => mockProc!.exit(0), 100);
  await server.stopServer();

  // Logs should be cleared
  expect(server.getLogs(10)).toEqual([]);
});

test("multiple sequential commands are tracked correctly", async () => {
  const fs = new MockFileSystem();
  const subprocessFactory = new MockSubprocessFactory();

  fs.addFile("./java", "");
  fs.addFile("server.jar", "");
  writeConfig(fs, ".", { javaVersion: 17, ram: "8G", localServerPort: 25565, proxies: [] });

  const server = new MinecraftServer({ filesystem: fs, javaVersion: 17, subprocessFactory });
  server.startServer();

  const mockProc = subprocessFactory.getLastSpawned();

  await server.sendCommand("say Hello");
  await server.sendCommand("give @a diamond");
  await server.sendCommand("time set day");

  expect(mockProc!.commands).toContain("say Hello");
  expect(mockProc!.commands).toContain("give @a diamond");
  expect(mockProc!.commands).toContain("time set day");
  expect(mockProc!.commands.length).toBe(3);
});

test("getLogs returns last n lines correctly", async () => {
  const fs = new MockFileSystem();
  const subprocessFactory = new MockSubprocessFactory();

  fs.addFile("./java", "");
  fs.addFile("server.jar", "");
  writeConfig(fs, ".", { javaVersion: 17, ram: "8G", localServerPort: 25565, proxies: [] });

  const server = new MinecraftServer({ filesystem: fs, javaVersion: 17, subprocessFactory });
  server.startServer();

  const mockProc = subprocessFactory.getLastSpawned();

  // Write 10 lines
  for (let i = 0; i < 10; i++) {
    mockProc!.writeStdout(`Line ${i}\n`);
  }

  await new Promise(resolve => setTimeout(resolve, 100));

  // Get last 3 lines
  const logs = server.getLogs(3);

  expect(logs.length).toBe(3);
  expect(logs).toContain("Line 7");
  expect(logs).toContain("Line 8");
  expect(logs).toContain("Line 9");
  expect(logs).not.toContain("Line 0");
});

test("log capture handles multiple newlines in single write", async () => {
  const fs = new MockFileSystem();
  const subprocessFactory = new MockSubprocessFactory();

  fs.addFile("./java", "");
  fs.addFile("server.jar", "");
  writeConfig(fs, ".", { javaVersion: 17, ram: "8G", localServerPort: 25565, proxies: [] });

  const server = new MinecraftServer({ filesystem: fs, javaVersion: 17, subprocessFactory });
  server.startServer();

  const mockProc = subprocessFactory.getLastSpawned();

  // Write multiple lines at once
  mockProc!.writeStdout("Line 1\nLine 2\nLine 3\n");

  await new Promise(resolve => setTimeout(resolve, 100));

  const logs = server.getLogs(10);

  expect(logs.length).toBe(3);
  expect(logs).toContain("Line 1");
  expect(logs).toContain("Line 2");
  expect(logs).toContain("Line 3");
});

test("startServer uses correct RAM from config", () => {
  const fs = new MockFileSystem();
  const subprocessFactory = new MockSubprocessFactory();

  fs.addFile("./java", "");
  fs.addFile("server.jar", "");
  writeConfig(fs, ".", { javaVersion: 21, ram: "16G", localServerPort: 25565, proxies: [] });

  const server = new MinecraftServer({ filesystem: fs, javaVersion: 21, subprocessFactory });
  server.startServer();

  expect(subprocessFactory.lastSpawnedCmd).toContain("-Xmx16G");
});

test("startServer uses correct Java version symlink", () => {
  const fs = new MockFileSystem();
  const subprocessFactory = new MockSubprocessFactory();

  fs.addFile("./java", "");
  fs.addFile("server.jar", "");
  writeConfig(fs, ".", { javaVersion: 8, ram: "4G", localServerPort: 25565, proxies: [] });

  const server = new MinecraftServer({ filesystem: fs, javaVersion: 8, subprocessFactory });
  server.startServer();

  expect(subprocessFactory.lastSpawnedCmd?.[0]).toBe("./java");
  expect(subprocessFactory.lastSpawnedCmd).toContain("-Xmx4G");
});

test("setupJava is callable", async () => {
  const fs = new MockFileSystem();
  const server = new MinecraftServer({ filesystem: fs, javaVersion: 21, subprocessFactory: new MockSubprocessFactory() });

  // Just verify the method exists and can be called
  // The actual implementation is tested in java.test.ts
  const result = await server.setupJava("/usr/lib/jvm");

  // We expect this to fail since we haven't set up the mock filesystem properly
  // but we're just checking that the method signature is correct
  expect(result).toBeDefined();
  expect(Array.isArray(result)).toBe(true);
});
