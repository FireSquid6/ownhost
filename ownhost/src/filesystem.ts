import {
  readFileSync,
  writeFileSync,
  existsSync,
  unlinkSync,
  mkdirSync,
  rmSync,
  readdirSync,
  statSync,
  copyFileSync
} from "node:fs";
import { join } from "node:path";

export interface FileSystem {
  readFile(path: string): string;
  readFileBytes(path: string): Uint8Array;
  writeFile(path: string, data: string | Uint8Array): void;
  exists(path: string): boolean;
  deleteFile(path: string): void;
  copyFile(src: string, dest: string): void;
  createDirectory(path: string, options?: { recursive?: boolean }): void;
  deleteDirectory(path: string, options?: { recursive?: boolean }): void;
  readDirectory(path: string): string[];
  stat(path: string): FileStats | null;
  joinPath(...paths: string[]): string;
  subsystem(direcory: string): FileSystem;
  getCwd(): string;
}

export interface FileStats {
  size: number;
  isFile: boolean;
  isDirectory: boolean;
  modifiedTime: Date;
  createdTime: Date;
}

class ScopedFileSystem implements FileSystem {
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
    return new ScopedFileSystem(this.resolvePath(directory), this.parent);
  }

  getCwd(): string {
    return this.root;
  }
}

export class BunFileSystem implements FileSystem {
  readFile(path: string): string {
    return readFileSync(path, "utf-8");
  }

  readFileBytes(path: string): Uint8Array {
    return readFileSync(path);
  }

  writeFile(path: string, data: string | Uint8Array): void {
    writeFileSync(path, data);
  }

  exists(path: string): boolean {
    return existsSync(path);
  }

  deleteFile(path: string): void {
    unlinkSync(path);
  }

  copyFile(src: string, dest: string): void {
    copyFileSync(src, dest);
  }

  createDirectory(path: string, options?: { recursive?: boolean }): void {
    mkdirSync(path, { recursive: options?.recursive ?? false });
  }

  deleteDirectory(path: string, options?: { recursive?: boolean }): void {
    rmSync(path, { recursive: options?.recursive ?? false });
  }

  readDirectory(path: string): string[] {
    if (!existsSync(path)) {
      throw new Error(`Directory does not exist: ${path}`);
    }
    return readdirSync(path);
  }

  stat(path: string): FileStats | null {
    if (!existsSync(path)) {
      return null;
    }

    const stats = statSync(path);
    return {
      size: stats.size,
      isFile: stats.isFile(),
      isDirectory: stats.isDirectory(),
      modifiedTime: stats.mtime,
      createdTime: stats.birthtime,
    };
  }

  joinPath(...paths: string[]): string {
    return join(...paths);
  }

  subsystem(directory: string): FileSystem {
    return new ScopedFileSystem(directory, this);
  }

  getCwd(): string {
    return process.cwd();
  }
}

export const fs: FileSystem = new BunFileSystem();
