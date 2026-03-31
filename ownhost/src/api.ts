import { SidekickIntegratedCovenantServer } from "@covenant-rpc/sidekick-bun-adapter";
import type { ServerManager } from "./manager";
import indexHtml from "./frontend/index.html";
import { covenant } from "./covenant";
import defineServerManagement from "./implementations/server-management";
import defineServerControl from "./implementations/server-control";
import defineServerData from "./implementations/server-data";

let manager: ServerManager | null = null;

export function getManager() {
  return manager;
}

export const covenantServer = new SidekickIntegratedCovenantServer(covenant, {
  contextGenerator: () => {},
  derivation: (): { manager: ServerManager } => {
    if (manager === null) {
      console.error("Server was started without the manager being defined");
      process.exit(1);
    }

    return { manager };
  }
});

defineServerManagement();
defineServerControl();
defineServerData();

covenantServer.assertAllDefined();

export function startApp(m: ServerManager, port: number) {
  manager = m;

  const server = Bun.serve({
    port: port,
    routes: {
      "/api/covenant": (req) => covenantServer.handle(req),
      "/socket": (req, s) => covenantServer.handleSocket(req, s),
      "/*": indexHtml,
    },
    websocket: covenantServer.getWebsocket(),
  });

  console.log(`App listening on ${server.url}`);
}
