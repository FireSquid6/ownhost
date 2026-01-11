// the manager should manage a directory that looks like the following:
// /templates
//   ... (various directories for server templates)
// /java
//   ... (all of the java installs)
// /servers
//   ... (each server, assigned to a MinecraftServer class)

import type { EmptyFallible, Fallible } from "./fallible";
import type { FileSystem } from "./filesystem";
import { MinecraftServer } from "./server";
import { readConfig, defaultConfig } from "./config";
import { err, ok, success } from "./fallible";
import path from "node:path";
import type { SubprocessFactory } from "./subprocess";

export class ServerManager {
  private servers: Map<string, MinecraftServer> = new Map();
  private fs: FileSystem;
  private cleanupOnFailure: boolean;
  private subprocessFactory?: SubprocessFactory;

  constructor(
    fs: FileSystem,
    cleanupOnFailure: boolean = true,
    subprocessFactory?: SubprocessFactory
  ) {
    this.fs = fs;
    this.cleanupOnFailure = cleanupOnFailure;
    this.subprocessFactory = subprocessFactory;

    // Create required directory structure
    if (!this.fs.exists("/templates")) {
      this.fs.createDirectory("/templates", { recursive: true });
    }
    if (!this.fs.exists("/java")) {
      this.fs.createDirectory("/java", { recursive: true });
    }
    if (!this.fs.exists("/servers")) {
      this.fs.createDirectory("/servers", { recursive: true });
    }

    try {
      this.initializeServers();
    } catch (e) {
      console.warn(`Failed to initialize servers from /servers: ${e}`);
    }
  }

  private initializeServers() {
    const serverEntries = this.fs.readDirectory("/servers");

    for (const serverName of serverEntries) {
      const serverPath = this.fs.joinPath("/servers", serverName);
      const stats = this.fs.stat(serverPath);

      if (!stats?.isDirectory) {
        continue;
      }

      // Read config to get Java version
      const [config, configErr] = readConfig(this.fs, serverPath);

      if (configErr || !config) {
        console.warn(
          `Skipping server "${serverName}": ${configErr}. Using default config.`
        );
        // default config case
        const serverFs = this.fs.subsystem(serverPath);
        const server = new MinecraftServer({
          filesystem: serverFs,
          javaVersion: defaultConfig().javaVersion,
          subprocessFactory: this.subprocessFactory,
        });
        this.servers.set(serverName, server);
      } else {
        const serverFs = this.fs.subsystem(serverPath);
        const server = new MinecraftServer({
          filesystem: serverFs,
          javaVersion: config.javaVersion,
          subprocessFactory: this.subprocessFactory,
        });
        this.servers.set(serverName, server);
      }
    }
  }

  async checkHealth() {
    // Check Java installations
    const javaVersions = [8, 16, 17, 21];
    for (const version of javaVersions) {
      const javaPath = `/java/java-${version}`;
      if (!this.fs.exists(javaPath)) {
        console.warn(`Java ${version} not installed at ${javaPath}`);
      }
    }

    // Verify integrity of all servers
    for (const [name, server] of this.servers) {
      const [, err] = server.verifyIntegrity();
      if (err) {
        console.warn(`Server "${name}" failed integrity check: ${err}`);
      }
    }
  }

  getServer(name: string): Fallible<MinecraftServer> {
    const server = this.servers.get(name);
    if (!server) {
      return err(`Server "${name}" not found`);
    }
    return ok(server);
  }

  getAll(): MinecraftServer[] {
    return Array.from(this.servers.values());
  }

  getAllWithNames(): Array<{ name: string; server: MinecraftServer }> {
    return Array.from(this.servers.entries()).map(([name, server]) => ({
      name,
      server,
    }));
  }

  getServerNames(): string[] {
    return Array.from(this.servers.keys());
  }

  private copyDirectory(fromPath: string, toPath: string): EmptyFallible {
    try {
      this.fs.createDirectory(toPath, { recursive: true });

      const entries = this.fs.readDirectory(fromPath);

      for (const entry of entries) {
        const fromEntry = this.fs.joinPath(fromPath, entry);
        const toEntry = this.fs.joinPath(toPath, entry);

        const stats = this.fs.stat(fromEntry);
        if (!stats) {
          return err(`Cannot stat ${fromEntry}`);
        }

        if (stats.isDirectory) {
          const [, dirErr] = this.copyDirectory(fromEntry, toEntry);
          if (dirErr) {
            return err(dirErr);
          }
        } else {
          const content = this.fs.readFileBytes(fromEntry);
          this.fs.writeFile(toEntry, content);
        }
      }

      return success();
    } catch (e) {
      return err(`Failed to copy directory: ${e}`);
    }
  }

  async create(name: string, templateName: string): Promise<EmptyFallible> {
    if (this.servers.has(name)) {
      return err(`Server "${name}" already exists`);
    }

    const templatePath = this.fs.joinPath("/templates", templateName);
    if (!this.fs.exists(templatePath)) {
      return err(`Template "${templateName}" not found`);
    }

    const [configResult, configErr] = readConfig(this.fs, templatePath);
    if (configErr || !configResult) {
      return err(`Failed to read template config: ${configErr}`);
    }
    const config = configResult;

    const serverPath = this.fs.joinPath("/servers", name);

    try {
      const [, copyErr] = this.copyDirectory(templatePath, serverPath);
      if (copyErr) {
        if (this.cleanupOnFailure) {
          this.fs.deleteDirectory(serverPath, { recursive: true });
        }
        return err(`Failed to copy template: ${copyErr}`);
      }

      const serverJarPath = this.fs.joinPath(serverPath, "server.jar");
      if (!this.fs.exists(serverJarPath)) {
        if (this.cleanupOnFailure) {
          this.fs.deleteDirectory(serverPath, { recursive: true });
        }
        return err("Template does not contain server.jar");
      }

      const serverFs = this.fs.subsystem(serverPath);
      const minecraftServer = new MinecraftServer({
        filesystem: serverFs,
        javaVersion: config.javaVersion,
        subprocessFactory: this.subprocessFactory,
      });

      // we need to escape from the filesystem abstraction for just a second
      const javaInstallDirectory = path.join(this.fs.getCwd(), "java");
      const [_, e] = await minecraftServer.setupJava(javaInstallDirectory);

      if (e !== null) {
        return err(`Error insalling server: ${e}`);
      }


      this.servers.set(name, minecraftServer);

      return success();
    } catch (e) {
      if (this.cleanupOnFailure && this.fs.exists(serverPath)) {
        this.fs.deleteDirectory(serverPath, { recursive: true });
      }
      return err(`Failed to create server: ${e}`);
    }
  }

  async closeAll() {
    await Promise.all(this.servers.values().map((v) => v.stopServer()));
  }

  async delete(name: string): Promise<EmptyFallible> {
    if (!this.servers.has(name)) {
      return err(`Server "${name}" not found`);
    }

    const s = this.servers.get(name)!;

    if (s.isRunning()) {
      const [_, e] = await s.stopServer();

      if (e !== null) {
        return err(`Error stopping server: ${e}`);
      }
    }


    this.servers.delete(name);


    const serverPath = this.fs.joinPath("/servers", name);
    try {
      this.fs.deleteDirectory(serverPath, { recursive: true });
      return success();
    } catch (e) {
      return err(`Failed to delete server directory: ${e}`);
    }
  }

  getTemplateNames(): string[] {
    if (!this.fs.exists("/templates")) {
      return [];
    }

    try {
      const entries = this.fs.readDirectory("/templates");

      const templateNames: string[] = [];
      for (const entry of entries) {
        const entryPath = this.fs.joinPath("/templates", entry);
        const stats = this.fs.stat(entryPath);

        if (stats?.isDirectory) {
          templateNames.push(entry);
        }
      }

      return templateNames;
    } catch (e) {
      console.warn(`Failed to read templates: ${e}`);
      return [];
    }
  }
}
