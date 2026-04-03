import { SidekickIntegratedCovenantServer } from "@covenant-rpc/sidekick-bun-adapter";
import type { ServerManager } from "./manager";
import indexHtml from "./frontend/index.html";
import { covenant } from "./covenant";
import { runtimeSchema } from "./runtimes";
import defineServerManagement from "./implementations/server-management";
import defineServerControl from "./implementations/server-control";
import defineServerData from "./implementations/server-data";

function jsonError(message: string, status: number): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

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
      "/api/upload-runtime": {
        POST: async (req) => {
          if (manager === null) return jsonError("Server not initialized", 500);

          let formData: FormData;
          try {
            formData = await req.formData();
          } catch {
            return jsonError("Invalid form data", 400);
          }

          const jar = formData.get("jar");
          if (!(jar instanceof File)) return jsonError("Missing jar file", 400);

          const raw = {
            name: formData.get("name"),
            jarFileName: jar.name,
            javaVersion: Number(formData.get("javaVersion")),
            defaultRam: formData.get("defaultRam"),
          };

          const parsed = runtimeSchema.safeParse(raw);
          if (!parsed.success) {
            return jsonError(parsed.error.issues[0]?.message ?? "Invalid input", 400);
          }
          const runtime = parsed.data;

          const jarBytes = new Uint8Array(await jar.arrayBuffer());
          const [, saveErr] = manager.runtimes.saveJar(runtime.jarFileName, jarBytes);
          if (saveErr !== null) return jsonError(saveErr, 500);

          const [, addErr] = manager.runtimes.addRuntime(runtime);
          if (addErr !== null) return jsonError(addErr, 500);

          return new Response(JSON.stringify({ success: true }), {
            headers: { "Content-Type": "application/json" },
          });
        },
      },
      "/*": indexHtml,
    },
    websocket: covenantServer.getWebsocket(),
  });

  console.log(`App listening on ${server.url}`);
}
