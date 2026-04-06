import { covenantServer, getManager } from "../api";

export default function defineServerData() {
  covenantServer.defineProcedure("getServerStatus", {
    resources: ({ inputs }) => [`server/${inputs.name}/status`],
    procedure: ({ inputs, derived: { manager }, error }) => {
      const [srv, serverErr] = manager.getServer(inputs.name);
      if (serverErr) error(serverErr, 404);
      const portInfo = srv!.getPortInfo();
      return {
        status: (srv!.isRunning() ? "started" : "stopped") as "started" | "stopped",
        localPort: portInfo.localPort,
        proxies: portInfo.proxies,
      };
    },
  });

  covenantServer.defineProcedure("getLogs", {
    resources: () => [],
    procedure: ({ inputs, derived: { manager }, error }) => {
      const [srv, serverErr] = manager.getServer(inputs.name);
      if (serverErr) error(serverErr, 404);

      const lines = inputs.lines ?? 100;
      return { logs: srv!.getLogs(lines) };
    },
  });

  covenantServer.defineProcedure("getProperty", {
    resources: ({ inputs }) => [`server/${inputs.name}/properties`],
    procedure: ({ inputs, derived: { manager }, error }) => {
      const [srv, serverErr] = manager.getServer(inputs.name);
      if (serverErr) error(serverErr, 404);

      return { value: srv!.getProperty(inputs.key) };
    },
  });

  covenantServer.defineProcedure("setProperty", {
    resources: ({ inputs }) => [`server/${inputs.name}/properties`],
    procedure: ({ inputs, derived: { manager }, error }) => {
      const [srv, serverErr] = manager.getServer(inputs.name);
      if (serverErr) error(serverErr, 404);

      try {
        srv!.setProperty(inputs.key, inputs.value, inputs.comment);
      } catch (e) {
        error(`Failed to set property: ${e}`, 500);
      }

      return { success: true };
    },
  });

  covenantServer.defineChannel("serverLogs", {
    onConnect: ({ params, reject }) => {
      const manager = getManager();
      if (manager === null) reject("Server not initialized", "server");

      const [srv, serverErr] = manager!.getServer(params.serverName!);
      if (serverErr) reject(serverErr, "client");

      const stream = srv!.streamLogs();
      if (!stream) reject("Server is not running", "client");

      const reader = stream!.getReader();
      const decoder = new TextDecoder();

      (async () => {
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            const text = decoder.decode(value, { stream: true });
            for (const line of text.split("\n")) {
              if (line.trim()) {
                await covenantServer.postChannelMessage(
                  "serverLogs",
                  { serverName: params.serverName! },
                  { log: line }
                );
              }
            }
          }
        } catch {
          // stream ended or client disconnected
        } finally {
          reader.releaseLock();
        }
      })();

      return { serverName: params.serverName! };
    },
    onMessage: () => {},
  });
}
