import type { FileSystem, FileStats } from "../src/filesystem";
import type { Subprocess, SubprocessFactory, SpawnOptions } from "../src/subprocess";
import { join } from "node:path";

export class MockFileSystem implements FileSystem {
  private files = new Map<string, string | Uint8Array>();
  private directories = new Set<string>();
  private stats = new Map<string, FileStats>();

  constructor() {
    this.directories.add("/");
  }

  addFile(path: string, content: string | Uint8Array): void {
    this.files.set(path, content);
    this.stats.set(path, {
      size: typeof content === "string" ? content.length : content.length,
      isFile: true,
      isDirectory: false,
      modifiedTime: new Date(),
      createdTime: new Date(),
    });
  }

  addDirectory(path: string): void {
    this.directories.add(path);
    this.stats.set(path, {
      size: 0,
      isFile: false,
      isDirectory: true,
      modifiedTime: new Date(),
      createdTime: new Date(),
    });
  }

  readFile(path: string): string {
    const content = this.files.get(path);
    if (content === undefined) {
      throw new Error(`File not found: ${path}`);
    }
    if (typeof content === "string") {
      return content;
    }
    return new TextDecoder().decode(content);
  }

  readFileBytes(path: string): Uint8Array {
    const content = this.files.get(path);
    if (content === undefined) {
      throw new Error(`File not found: ${path}`);
    }
    if (typeof content === "string") {
      return new TextEncoder().encode(content);
    }
    return content;
  }

  writeFile(path: string, data: string | Uint8Array): void {
    this.files.set(path, data);
    this.stats.set(path, {
      size: typeof data === "string" ? data.length : data.length,
      isFile: true,
      isDirectory: false,
      modifiedTime: new Date(),
      createdTime: new Date(),
    });
  }

  exists(path: string): boolean {
    return this.files.has(path) || this.directories.has(path);
  }

  deleteFile(path: string): void {
    if (!this.files.has(path)) {
      throw new Error(`File not found: ${path}`);
    }
    this.files.delete(path);
    this.stats.delete(path);
  }

  copyFile(src: string, dest: string): void {
    const content = this.readFileBytes(src);
    this.writeFile(dest, content);
  }

  createDirectory(path: string, options?: { recursive?: boolean }): void {
    if (options?.recursive) {
      const parts = path.split("/").filter(p => p);
      let current = "/";
      for (const part of parts) {
        current = this.joinPath(current, part);
        this.directories.add(current);
      }
    } else {
      this.directories.add(path);
    }
    this.stats.set(path, {
      size: 0,
      isFile: false,
      isDirectory: true,
      modifiedTime: new Date(),
      createdTime: new Date(),
    });
  }

  deleteDirectory(path: string, options?: { recursive?: boolean }): void {
    if (!this.directories.has(path)) {
      throw new Error(`Directory not found: ${path}`);
    }

    if (options?.recursive) {
      const toDelete = Array.from(this.files.keys()).filter(f => f.startsWith(path));
      toDelete.forEach(f => {
        this.files.delete(f);
        this.stats.delete(f);
      });

      const dirsToDelete = Array.from(this.directories).filter(d => d.startsWith(path));
      dirsToDelete.forEach(d => this.directories.delete(d));
    } else {
      this.directories.delete(path);
      this.stats.delete(path);
    }
  }

  readDirectory(path: string): string[] {
    if (!this.directories.has(path)) {
      throw new Error(`Directory not found: ${path}`);
    }

    const entries = new Set<string>();

    for (const file of this.files.keys()) {
      if (file.startsWith(path) && file !== path) {
        const relativePath = file.slice(path.length).replace(/^\//, "");
        const firstPart = relativePath.split("/")[0];
        if (firstPart) {
          entries.add(firstPart);
        }
      }
    }

    for (const dir of this.directories) {
      if (dir.startsWith(path) && dir !== path) {
        const relativePath = dir.slice(path.length).replace(/^\//, "");
        const firstPart = relativePath.split("/")[0];
        if (firstPart) {
          entries.add(firstPart);
        }
      }
    }

    return Array.from(entries);
  }

  stat(path: string): FileStats | null {
    return this.stats.get(path) ?? null;
  }

  joinPath(...paths: string[]): string {
    return join(...paths);
  }

  subsystem(directory: string): FileSystem {
    return new MockScopedFileSystem(directory, this);
  }

  getCwd(): string {
    return "/";
  }

  clear(): void {
    this.files.clear();
    this.directories.clear();
    this.stats.clear();
    this.directories.add("/");
  }
}

class MockScopedFileSystem implements FileSystem {
  constructor(
    private root: string,
    private parent: FileSystem
  ) {}

  private resolvePath(path: string): string {
    return join(this.root, path);
  }

  readFile(path: string): string {
    return this.parent.readFile(this.resolvePath(path));
  }

  readFileBytes(path: string): Uint8Array {
    return this.parent.readFileBytes(this.resolvePath(path));
  }

  writeFile(path: string, data: string | Uint8Array): void {
    return this.parent.writeFile(this.resolvePath(path), data);
  }

  exists(path: string): boolean {
    return this.parent.exists(this.resolvePath(path));
  }

  deleteFile(path: string): void {
    return this.parent.deleteFile(this.resolvePath(path));
  }

  copyFile(src: string, dest: string): void {
    return this.parent.copyFile(this.resolvePath(src), this.resolvePath(dest));
  }

  createDirectory(path: string, options?: { recursive?: boolean }): void {
    return this.parent.createDirectory(this.resolvePath(path), options);
  }

  deleteDirectory(path: string, options?: { recursive?: boolean }): void {
    return this.parent.deleteDirectory(this.resolvePath(path), options);
  }

  readDirectory(path: string): string[] {
    return this.parent.readDirectory(this.resolvePath(path));
  }

  stat(path: string): FileStats | null {
    return this.parent.stat(this.resolvePath(path));
  }

  joinPath(...paths: string[]): string {
    return join(...paths);
  }

  subsystem(directory: string): FileSystem {
    return new MockScopedFileSystem(this.resolvePath(directory), this.parent);
  }

  getCwd(): string {
    return this.root;
  }
}

export class MockSubprocess implements Subprocess {
  private stdoutController!: ReadableStreamDefaultController<Uint8Array>;
  private stderrController!: ReadableStreamDefaultController<Uint8Array>;
  private exitResolve!: (value: number) => void;
  private hasExited = false;
  private autoExitOnKill = true;

  stdin: WritableStream<Uint8Array>;
  stdout: ReadableStream<Uint8Array>;
  stderr: ReadableStream<Uint8Array>;
  exited: Promise<number>;
  pid: number;

  commands: string[] = [];

  constructor() {
    this.pid = Math.floor(Math.random() * 10000);

    this.stdin = new WritableStream<Uint8Array>({
      write: (chunk) => {
        const text = new TextDecoder().decode(chunk);
        this.commands.push(text.trim());
      },
    });

    this.stdout = new ReadableStream<Uint8Array>({
      start: (controller) => {
        this.stdoutController = controller;
      },
    });

    this.stderr = new ReadableStream<Uint8Array>({
      start: (controller) => {
        this.stderrController = controller;
      },
    });

    this.exited = new Promise<number>((resolve) => {
      this.exitResolve = resolve;
    });
  }

  writeStdout(text: string) {
    const encoded = new TextEncoder().encode(text);
    this.stdoutController.enqueue(encoded);
  }

  writeStderr(text: string) {
    const encoded = new TextEncoder().encode(text);
    this.stderrController.enqueue(encoded);
  }

  exit(code: number = 0) {
    if (this.hasExited) return;
    this.hasExited = true;
    this.stdoutController.close();
    this.stderrController.close();
    this.exitResolve(code);
  }

  kill(signal?: number | NodeJS.Signals) {
    // By default, auto-exit when killed (simulates normal process behavior)
    // Tests can disable this to test timeout scenarios
    if (this.autoExitOnKill) {
      if (signal === "SIGINT" || signal === 2) {
        this.exit(0);
      } else {
        this.exit(1);
      }
    }
  }

  disableAutoExit() {
    this.autoExitOnKill = false;
  }
}

export class MockSubprocessFactory implements SubprocessFactory {
  spawned: MockSubprocess[] = [];
  lastSpawnedCmd: string[] | null = null;
  lastSpawnedOptions: SpawnOptions | null = null;

  spawn(cmd: string[], options?: SpawnOptions): Subprocess {
    this.lastSpawnedCmd = cmd;
    this.lastSpawnedOptions = options || null;

    const subprocess = new MockSubprocess();
    this.spawned.push(subprocess);

    return subprocess;
  }

  getLastSpawned(): MockSubprocess | null {
    return this.spawned[this.spawned.length - 1] || null;
  }

  clear() {
    this.spawned = [];
    this.lastSpawnedCmd = null;
    this.lastSpawnedOptions = null;
  }
}
