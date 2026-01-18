import { Elysia, t } from "elysia";
import type { ServerManager } from "./manager";
import indexHtml from "./frontend/index.html";

// TODO routes:
// - list running servers
// - server performance
const app = new Elysia()
  .state("manager", {} as ServerManager)

  .get("/servers", ({ store }) => {
    const manager = store.manager as ServerManager;
    const servers = manager.getServerNames();
    return { servers };
  })

  .get("/templates", ({ store }) => {
    const manager = store.manager as ServerManager;
    const templates = manager.getTemplateNames();
    return { templates };
  })

  .post(
    "/servers/:name/start",
    async ({ params, store }) => {
      const manager = store.manager as ServerManager;
      const [server, serverErr] = manager.getServer(params.name);

      if (serverErr) {
        return { success: false, error: serverErr };
      }

      const [, startErr] = server!.startServer();
      if (startErr) {
        return { success: false, error: startErr };
      }

      return { success: true };
    },
    {
      params: t.Object({
        name: t.String(),
      }),
    }
  )

  // Stop a server
  .post(
    "/servers/:name/stop",
    async ({ params, store }) => {
      const manager = store.manager as ServerManager;
      const [server, serverErr] = manager.getServer(params.name);

      if (serverErr) {
        return { success: false, error: serverErr };
      }

      const [, stopErr] = await server!.stopServer();
      if (stopErr) {
        return { success: false, error: stopErr };
      }

      return { success: true };
    },
    {
      params: t.Object({
        name: t.String(),
      }),
    }
  )

  .post(
    "/servers/:name/restart",
    async ({ params, store }) => {
      const manager = store.manager as ServerManager;
      const [server, serverErr] = manager.getServer(params.name);

      if (serverErr) {
        return { success: false, error: serverErr };
      }

      const [, restartErr] = await server!.restartServer();
      if (restartErr) {
        return { success: false, error: restartErr };
      }

      return { success: true };
    },
    {
      params: t.Object({
        name: t.String(),
      }),
    }
  )

  .post(
    "/servers/:name/command",
    async ({ params, body, store }) => {
      const manager = store.manager as ServerManager;
      const [server, serverErr] = manager.getServer(params.name);

      if (serverErr) {
        return { success: false, error: serverErr };
      }

      const [, cmdErr] = await server!.sendCommand(body.command);
      if (cmdErr) {
        return { success: false, error: cmdErr };
      }

      return { success: true };
    },
    {
      params: t.Object({
        name: t.String(),
      }),
      body: t.Object({
        command: t.String(),
      }),
    }
  )

  .get(
    "/servers/:name/logs",
    ({ params, query, store }) => {
      const manager = store.manager as ServerManager;
      const [server, serverErr] = manager.getServer(params.name);

      if (serverErr) {
        return { success: false, error: serverErr };
      }

      const lines = query.lines ? parseInt(query.lines, 10) : 100;
      const logs = server!.getLogs(lines);

      return { success: true, logs };
    },
    {
      params: t.Object({
        name: t.String(),
      }),
      query: t.Object({
        lines: t.Optional(t.String()),
      }),
    }
  )

  .post("/servers", async ({ store, body, status }) => {
    const manager = store.manager

    const [_, err] = await manager.create(body.name, body.template);

    if (err !== null) {
      return status(500, `Error creating server: ${err}`); 
    }

    return status(201, "Created");
  }, {
    body: t.Object({
      name: t.String(),
      template: t.String(),
    })
  })

  .delete("/servers/:name", async ({ store, params, status }) => {
    const manager = store.manager;

    const [_, err] = await manager.delete(params.name);

    if (err !== null) {
      return status(500, `Error creating server: ${err}`);
    }

    return status(204, "No Content");
  })

  // Stream logs (Server-Sent Events)
  .get(
    "/servers/:name/properties/:key",
    ({ params, store }) => {
      const manager = store.manager as ServerManager;
      const [server, serverErr] = manager.getServer(params.name);

      if (serverErr) {
        return { success: false, error: serverErr };
      }

      const value = server!.getProperty(params.key);

      if (value === undefined) {
        return { success: false, error: `Property '${params.key}' not found` };
      }

      return { success: true, value };
    },
    {
      params: t.Object({
        name: t.String(),
        key: t.String(),
      }),
    }
  )

  .post(
    "/servers/:name/properties/:key",
    ({ params, body, store }) => {
      const manager = store.manager as ServerManager;
      const [server, serverErr] = manager.getServer(params.name);

      if (serverErr) {
        return { success: false, error: serverErr };
      }

      try {
        server!.setProperty(params.key, body.value, body.comment);
        return { success: true };
      } catch (e) {
        return { success: false, error: `Failed to set property: ${e}` };
      }
    },
    {
      params: t.Object({
        name: t.String(),
        key: t.String(),
      }),
      body: t.Object({
        value: t.String(),
        comment: t.Optional(t.String()),
      }),
    }
  )

  .get(
    "/servers/:name/logs/stream",
    ({ params, store }) => {
      const manager = store.manager as ServerManager;
      const [server, serverErr] = manager.getServer(params.name);

      if (serverErr) {
        return new Response(JSON.stringify({ error: serverErr }), {
          status: 404,
          headers: { "Content-Type": "application/json" },
        });
      }

      const stream = server!.streamLogs();
      if (!stream) {
        return new Response(
          JSON.stringify({ error: "Server is not running" }),
          {
            status: 400,
            headers: { "Content-Type": "application/json" },
          }
        );
      }

      // Transform the raw bytes stream to SSE format
      const reader = stream.getReader();
      const decoder = new TextDecoder();

      const sseStream = new ReadableStream({
        async start(controller) {
          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;

              const text = decoder.decode(value, { stream: true });
              const lines = text.split("\n");

              for (const line of lines) {
                if (line.trim()) {
                  const sseMessage = `data: ${JSON.stringify({ log: line })}\n\n`;
                  controller.enqueue(new TextEncoder().encode(sseMessage));
                }
              }
            }
          } catch (error) {
            controller.error(error);
          } finally {
            controller.close();
          }
        },
      });

      return new Response(sseStream, {
        headers: {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
          Connection: "keep-alive",
        },
      });
    },
    {
      params: t.Object({
        name: t.String(),
      }),
    }
  )
  // it's important that this route be last--
  .get("/*", () => {
    console.log("Getting the index html page");
    console.log(indexHtml);
    return indexHtml;
  })

export function startApp(manager: ServerManager, port: number) {
  app.store.manager = manager;
  // we use bun.serve to take advantage of html bundling
  // and hot reloading
  const server = Bun.serve({
    port: port,
    routes: {
      "/api/*": (req) => {
        return app.handle(req);
      },
      "/*": indexHtml,
    }
  });

  console.log(`App listening on ${server.url}`);
}

export type App = typeof app;
