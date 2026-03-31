import { z } from "zod";
import type { RemoteTemplate } from "../covenant";

const GAME_VERSIONS_URL = "https://meta.fabricmc.net/v2/versions/game";
const INSTALLER_VERSIONS_URL = "https://meta.fabricmc.net/v2/versions/installer";
const LOADER_VERSIONS_URL = "https://meta.fabricmc.net/v2/versions/loader";

const gameVersionSchema = z.object({
  version: z.string(),
  stable: z.boolean(),
});
type GameVersion = z.infer<typeof gameVersionSchema>;

const installerSchema = z.object({
  url: z.string(),
  maven: z.string(),
  version: z.string(),
  stable: z.boolean(),
});

const loaderSchema = z.object({
  separator: z.string(),
  build: z.number(),
  maven: z.string(),
  version: z.string(),
  stable: z.boolean(),
})
type FabricLoader = z.infer<typeof loaderSchema>;

async function getGameVersions(): Promise<GameVersion[]> {
  const response = await fetch(GAME_VERSIONS_URL);
  const body = await response.json();
  const versions = z.array(gameVersionSchema).parse(body);


  return versions;
}

async function getInstallerVersions(): Promise<string[]> {
  const response = await fetch(INSTALLER_VERSIONS_URL);
  const body = await response.json();
  const installers = z.array(installerSchema).parse(body);

  const installerVersions: string[] = [];
  for (const i of installers) {
    if (i.stable) {
      installerVersions.push(i.version);
    }
  }

  return installerVersions;

}

async function getLoaderVersions(): Promise<FabricLoader[]> {
  const response = await fetch(LOADER_VERSIONS_URL);
  const body = await response.json();
  const loaders = z.array(loaderSchema).parse(body);

  return loaders;
}


function getDownloadUrl(gameVersion: string, loaderVersion: string, installerVersion: string) {
  return `https://meta.fabricmc.net/v2/versions/loader/${gameVersion}/${loaderVersion}/${installerVersion}/server/jar`;
}

export async function fetchFabricTemplates(): Promise<RemoteTemplate[]> {
  const gameVersions = await getGameVersions();
  const loaderVersions = await getLoaderVersions();
  const installerVersions = await getInstallerVersions();
  const templates: RemoteTemplate[] = [];


  for (const installer of installerVersions) {
    for (const loader of loaderVersions) {
      for (const game of gameVersions) {
        // don't allow *both* an unstable loader version and unstable
        // game version. That's pointless.
        if (!game.stable && !loader.stable) {
          continue;
        }

        const stable = game.stable && loader.stable;

        const url = getDownloadUrl(game.version, loader.version, installer);
        const response = await fetch(url);


        if (response.ok) {
          console.log(`OK - ${url}`);
          templates.push({
            id: `fabric-${game.version}-${loader.version}-${installer}`,
            runtime: "fabric",
            runtimeVersion: loader.version,
            minecraftVersion: game.version,
            description: `Fabric loader ${loader.version} running minecraft ${game.version}.`,
            stable,
            downloadUrl: url,
          });
        } else {
          console.log(`ERR - ${url}`);
        }
      }
    }
  }

  return templates;

}
