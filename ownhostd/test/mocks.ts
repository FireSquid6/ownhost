import type { FileSystem, FileStats } from "../src/filesystem";
import type { SubprocessRunner, ProcessResult, ProcessOptions, RunningProcess } from "../src/subprocess";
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
}

class MockRunningProcess implements RunningProcess {
  private stdoutController: ReadableStreamDefaultController<Uint8Array> | null = null;
  private stderrController: ReadableStreamDefaultController<Uint8Array> | null = null;
  private stdinWriter: WritableStreamDefaultWriter<Uint8Array> | null = null;

  public readonly stdout: ReadableStream<Uint8Array> | null;
  public readonly stderr: ReadableStream<Uint8Array> | null;
  public readonly stdin: WritableStream<Uint8Array> | null;

  constructor(
    public pid: number,
    private result: ProcessResult,
    private killed = false,
    private onStdinWrite?: (data: Uint8Array) => void
  ) {
    this.stdout = new ReadableStream<Uint8Array>({
      start: (controller) => {
        this.stdoutController = controller;
        if (result.stdout) {
          controller.enqueue(new TextEncoder().encode(result.stdout));
        }
      },
    });

    this.stderr = new ReadableStream<Uint8Array>({
      start: (controller) => {
        this.stderrController = controller;
        if (result.stderr) {
          controller.enqueue(new TextEncoder().encode(result.stderr));
        }
      },
    });

    this.stdin = new WritableStream<Uint8Array>({
      write: (chunk) => {
        if (this.onStdinWrite) {
          this.onStdinWrite(chunk);
        }
      },
      close: () => {
        // stdin closed
      },
    });
  }

  writeStdout(data: string | Uint8Array): void {
    if (this.stdoutController) {
      const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
      this.stdoutController.enqueue(bytes);
    }
  }

  writeStderr(data: string | Uint8Array): void {
    if (this.stderrController) {
      const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
      this.stderrController.enqueue(bytes);
    }
  }

  closeStdout(): void {
    if (this.stdoutController) {
      this.stdoutController.close();
    }
  }

  closeStderr(): void {
    if (this.stderrController) {
      this.stderrController.close();
    }
  }

  kill(signal?: number): void {
    this.killed = true;
    this.closeStdout();
    this.closeStderr();
  }

  async wait(): Promise<ProcessResult> {
    if (this.killed) {
      return {
        stdout: "",
        stderr: "Process was killed",
        exitCode: -1,
        success: false,
      };
    }
    return this.result;
  }
}

export class MockSubprocessRunner implements SubprocessRunner {
  private nextPid = 1000;
  private commandHandlers = new Map<
    string,
    (args: string[], options?: ProcessOptions) => ProcessResult | MockRunningProcess
  >();
  private defaultResult: ProcessResult = {
    stdout: "",
    stderr: "",
    exitCode: 0,
    success: true,
  };
  private stdinHandler?: (data: Uint8Array) => void;

  setCommandHandler(
    command: string,
    handler: (args: string[], options?: ProcessOptions) => ProcessResult | MockRunningProcess
  ): void {
    this.commandHandlers.set(command, handler);
  }

  setDefaultResult(result: ProcessResult): void {
    this.defaultResult = result;
  }

  setStdinHandler(handler: (data: Uint8Array) => void): void {
    this.stdinHandler = handler;
  }

  async run(command: string[], options?: ProcessOptions): Promise<ProcessResult> {
    const [cmd, ...args] = command;
    const handler = this.commandHandlers.get(cmd);
    if (handler) {
      const result = handler(args, options);
      if (result instanceof MockRunningProcess) {
        return await result.wait();
      }
      return result;
    }
    return this.defaultResult;
  }

  spawn(command: string[], options?: ProcessOptions): RunningProcess {
    const [cmd, ...args] = command;
    const handler = this.commandHandlers.get(cmd);
    if (handler) {
      const result = handler(args, options);
      if (result instanceof MockRunningProcess) {
        return result;
      }
      return new MockRunningProcess(this.nextPid++, result, false, this.stdinHandler);
    }
    return new MockRunningProcess(this.nextPid++, this.defaultResult, false, this.stdinHandler);
  }

  async shell(command: string, options?: ProcessOptions): Promise<ProcessResult> {
    const handler = this.commandHandlers.get("sh");
    if (handler) {
      const result = handler(["-c", command], options);
      if (result instanceof MockRunningProcess) {
        return await result.wait();
      }
      return result;
    }
    return this.defaultResult;
  }

  clear(): void {
    this.commandHandlers.clear();
    this.defaultResult = {
      stdout: "",
      stderr: "",
      exitCode: 0,
      success: true,
    };
    this.stdinHandler = undefined;
  }
}
