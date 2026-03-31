import type { FileSystem } from "./filesystem";
import { z } from "zod";
import { success, err, type EmptyFallible, type AsyncFallible, ok } from "./fallible";
import { writeConfig, type OwnhostConfig } from "./config";

export const runtimeSchema = z.object({
  // unique across runtimes
  name: z.string(),
  jarFileName: z.string(),
  javaVersion: z.union([
    z.literal(8),
    z.literal(16),
    z.literal(17),
    z.literal(21),
  ]),
  defaultRam: z.string(),
});

export type Runtime = z.infer<typeof runtimeSchema>;

const runtimesListSchema = z.array(runtimeSchema);

const RUNTIMES_FILE = "/runtimes.json";

export class RuntimesManager {
  private fs: FileSystem;

  constructor(filesystem: FileSystem) {
    this.fs = filesystem;
    if (!this.fs.exists("/runtimes")) {
      this.fs.createDirectory("/runtimes", { recursive: true });
    }
  }

  async getRuntimes(): AsyncFallible<Runtime[]> {
    if (!this.fs.exists(RUNTIMES_FILE)) {
      return ok([]);
    }

    try {
      const content = this.fs.readFile(RUNTIMES_FILE);
      const parsed = JSON.parse(content);
      const result = runtimesListSchema.safeParse(parsed);
      if (!result.success) {
        return err(`Invalid runtimes.json: ${result.error.message}`);
      }
      // Filter out runtimes whose jar no longer exists in /runtimes/
      const valid = result.data.filter((r) =>
        this.fs.exists(`/runtimes/${r.jarFileName}`)
      );
      return ok(valid);
    } catch (e) {
      return err(`Failed to read runtimes.json: ${e}`);
    }
  }

  async getRuntimeNames(): Promise<string[]> {
    const [runtimes, e] = await this.getRuntimes();
    if (e !== null) return [];
    return runtimes.map((r) => r.name);
  }

  async deleteRuntime(name: string): Promise<EmptyFallible> {
    const [runtimes, e] = await this.getRuntimes();
    if (e !== null) return err(e);

    const index = runtimes.findIndex((r) => r.name === name);
    if (index === -1) {
      return err(`Runtime "${name}" does not exist`);
    }

    runtimes.splice(index, 1);

    try {
      this.fs.writeFile(RUNTIMES_FILE, JSON.stringify(runtimes, null, 2));
      return success();
    } catch (e) {
      return err(`Failed to write runtimes.json: ${e}`);
    }
  }

  async addRuntime(runtime: Runtime): Promise<EmptyFallible> {
    const [runtimes, e] = await this.getRuntimes();
    if (e !== null) return err(e);

    if (runtimes.some((r) => r.name === runtime.name)) {
      return err(`Runtime "${runtime.name}" already exists`);
    }

    runtimes.push(runtime);

    try {
      this.fs.writeFile(RUNTIMES_FILE, JSON.stringify(runtimes, null, 2));
      return success();
    } catch (e) {
      return err(`Failed to write runtimes.json: ${e}`);
    }
  }

  async setupServer(runtimeName: string, serverName: string): AsyncFallible<Runtime> {
    const [runtimes, e] = await this.getRuntimes();
    if (e !== null) {
      return err(`Failed to get runtimes: ${e}`);
    }
    const runtime = runtimes.find((r) => r.name === runtimeName);

    if (!runtime) {
      return err(`Runtime "${runtimeName}" does not exist`);
    }

    this.fs.createDirectory(`/servers/${serverName}`, { recursive: true });
    this.fs.copyFile(
      `/runtimes/${runtime.jarFileName}`,
      `/servers/${serverName}/server.jar`
    );

    const config: OwnhostConfig = {
      javaVersion: runtime.javaVersion,
      ram: runtime.defaultRam,
      localServerPort: 25565,
      proxies: [],
    };

    writeConfig(this.fs, `/servers/${serverName}`, config);

    return ok(runtime);
  }
}
