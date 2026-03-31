import { test, expect, beforeEach, afterEach } from "bun:test";
import { BunFileSystem } from "../src/filesystem";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

let tmpDir: string;
let fs: BunFileSystem;

beforeEach(() => {
  tmpDir = mkdtempSync(join(tmpdir(), "ownhost-fs-test-"));
  fs = new BunFileSystem();
});

afterEach(() => {
  rmSync(tmpDir, { recursive: true });
});

test("copyFile copies file contents to destination", () => {
  const src = join(tmpDir, "source.txt");
  const dest = join(tmpDir, "dest.txt");
  fs.writeFile(src, "hello world");

  fs.copyFile(src, dest);

  expect(fs.readFile(dest)).toBe("hello world");
});

test("copyFile overwrites existing destination file", () => {
  const src = join(tmpDir, "source.txt");
  const dest = join(tmpDir, "dest.txt");
  fs.writeFile(src, "new content");
  fs.writeFile(dest, "old content");

  fs.copyFile(src, dest);

  expect(fs.readFile(dest)).toBe("new content");
});

test("copyFile does not modify source file", () => {
  const src = join(tmpDir, "source.txt");
  const dest = join(tmpDir, "dest.txt");
  fs.writeFile(src, "original");

  fs.copyFile(src, dest);

  expect(fs.readFile(src)).toBe("original");
});

test("copyFile works through subsystem", () => {
  const sub = fs.subsystem(tmpDir);
  sub.writeFile("source.txt", "subsystem content");

  sub.copyFile("source.txt", "dest.txt");

  expect(sub.readFile("dest.txt")).toBe("subsystem content");
});

test("copyFile throws when source does not exist", () => {
  const src = join(tmpDir, "nonexistent.txt");
  const dest = join(tmpDir, "dest.txt");

  expect(() => fs.copyFile(src, dest)).toThrow();
});
