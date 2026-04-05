import { z } from "zod";
import type { EmptyFallible, Fallible } from "./fallible";
import { err, ok, success } from "./fallible";
import type { FileSystem } from "./filesystem";

const OwnhostConfigSchema = z.object({
  javaVersion: z.union([
    z.literal(8),
    z.literal(16),
    z.literal(17),
    z.literal(21),
    z.literal(25),
  ]),
  ram: z.string(),
  // when starting, the server.properties needs to be updated with this
  localServerPort: z.number(),
  proxies: z.array(z.object({
    localPort: z.number(),
    remotePort: z.number(),
    remoteAddress: z.string(),
  })),
});

export type OwnhostConfig = z.infer<typeof OwnhostConfigSchema>;

export function defaultConfig(): OwnhostConfig {
  return { javaVersion: 21, ram: "8G", localServerPort: 25565, proxies: [] };
}

export function readConfig(
  fs: FileSystem,
  directory: string
): Fallible<OwnhostConfig> {
  const configPath = fs.joinPath(directory, "ownhost.json");

  if (!fs.exists(configPath)) {
    return err(`Config file not found at ${configPath}`);
  }

  try {
    const content = fs.readFile(configPath);
    const parsed = JSON.parse(content);

    const result = OwnhostConfigSchema.safeParse(parsed);
    if (!result.success) {
      return err(`Config validation failed: ${result.error.message}`);
    }

    return ok(result.data);
  } catch (e) {
    return err(`Failed to read config: ${e}`);
  }
}

export function writeConfig(
  fs: FileSystem,
  directory: string,
  config: OwnhostConfig
): EmptyFallible {
  const configPath = fs.joinPath(directory, "ownhost.json");

  try {
    const content = JSON.stringify(config, null, 2);
    fs.writeFile(configPath, content);
    return success();
  } catch (e) {
    return err(`Failed to write config: ${e}`);
  }
}
