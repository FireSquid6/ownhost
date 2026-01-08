import type { FileSystem, FileStats } from "../src/filesystem";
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

