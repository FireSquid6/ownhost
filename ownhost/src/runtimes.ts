import type { FileSystem } from "./filesystem";
import { z } from "zod";
import { success, err, type EmptyFallible, type Fallible, ok } from "./fallible";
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
    z.literal(25),
    z.literal(25),
  ]),
  defaultRam: z.string(),
});


export type Runtime = z.infer<typeof runtimeSchema>;

const runtimesListSchema = z.array(runtimeSchema);

const RUNTIMES_FILE = "/runtimes.json";


interface DefaultRuntime {
  runtimeConfig: Runtime;
  downloadUrl: string;
}

const defaultRuntimes: DefaultRuntime[] = [
  {
    runtimeConfig: {
      name: "fabric-1.26-0.18.5",
      jarFileName: "fabric-1.26-0.18.5-server.jar",
      javaVersion: 25,
      defaultRam: "4G"
    },
    downloadUrl: "https://meta.fabricmc.net/v2/versions/loader/26.1/0.18.5/1.1.1/server/jar"
  },
]

export class RuntimesManager {
  private fs: FileSystem;

  constructor(filesystem: FileSystem) {
    this.fs = filesystem;
    if (!this.fs.exists("/runtimes")) {
      this.fs.createDirectory("/runtimes", { recursive: true });
    }
  }

  async initializeRuntimes(): Promise<EmptyFallible> {
    const [runtimes, runtimeError] = this.getRuntimes();
    if (runtimeError !== null) {
      return err(`Couldn't find runtime: ${runtimeError}`);
    }

    // don't initialize if we have stuff already
    if (runtimes.length !== 0) {
      return success();
    }

    for (const { runtimeConfig, downloadUrl } of defaultRuntimes) {
      const jarPath = `/runtimes/${runtimeConfig.jarFileName}`;
      const response = await fetch(downloadUrl);
      if (!response.ok) {
        return err(`Failed to download ${runtimeConfig.name}: HTTP ${response.status}`);
      }
      const buffer = await response.arrayBuffer();
      this.fs.writeFile(jarPath, new Uint8Array(buffer));

      const [, addErr] = this.addRuntime(runtimeConfig);
      if (addErr !== null) {
        return err(`Failed to register ${runtimeConfig.name}: ${addErr}`);
      }
    }

    return success();
  }

  getRuntimes(): Fallible<Runtime[]> {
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

  getRuntimeNames(): string[] {
    const [runtimes, e] = this.getRuntimes();
    if (e !== null) return [];
    return runtimes.map((r) => r.name);
  }

  deleteRuntime(name: string): EmptyFallible {
    const [runtimes, e] = this.getRuntimes();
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

  saveJar(fileName: string, data: Uint8Array): EmptyFallible {
    try {
      this.fs.writeFile(`/runtimes/${fileName}`, data);
      return success();
    } catch (e) {
      return err(`Failed to save jar: ${e}`);
    }
  }

  addRuntime(runtime: Runtime): EmptyFallible {
    const [runtimes, e] = this.getRuntimes();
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

  setupServer(runtimeName: string, serverName: string): Fallible<Runtime> {
    const [runtimes, e] = this.getRuntimes();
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
