import { covenantServer } from "../api";

export default function defineServerManagement() {
  covenantServer.defineProcedure("getServers", {
    resources: () => ["servers"],
    procedure: ({ derived: { manager } }) => {
      return { servers: manager.getServerNames() };
    },
  });

  covenantServer.defineProcedure("getRuntimes", {
    resources: () => ["runtimes"],
    procedure: async ({ derived: { manager } }) => {
      const runtimes = await manager.getRuntimeNames();
      return { runtimes };
    },
  });

  covenantServer.defineProcedure("getAllServerStatuses", {
    resources: () => ["servers", "server-statuses"],
    procedure: ({ derived: { manager } }) => {
      const servers = manager.getAllWithNames().map(({ name, server }) => ({
        name,
        status: (server.isRunning() ? "started" : "stopped") as "started" | "stopped",
      }));
      return { servers };
    },
  });

  covenantServer.defineProcedure("getRuntimeDetails", {
    resources: () => ["runtimes"],
    procedure: async ({ derived: { manager } }) => {
      const [runtimes] = await manager.runtimes.getRuntimes();
      return { runtimes: runtimes ?? [] };
    },
  });

  covenantServer.defineProcedure("deleteRuntime", {
    resources: () => ["runtimes"],
    procedure: async ({ inputs, derived: { manager }, error }) => {
      const [, err] = await manager.runtimes.deleteRuntime(inputs.name);
      if (err !== null) error(err, 500);
      return { success: true };
    },
  });

  covenantServer.defineProcedure("createServer", {
    resources: () => ["servers"],
    procedure: async ({ inputs, derived: { manager }, error }) => {
      const [, err] = await manager.create(inputs.name, inputs.runtime);
      if (err !== null) error(err, 500);
      return { success: true };
    },
  });

  covenantServer.defineProcedure("deleteServer", {
    resources: () => ["servers"],
    procedure: async ({ inputs, derived: { manager }, error }) => {
      const [, err] = await manager.delete(inputs.name);
      if (err !== null) error(err, 500);
      return { success: true };
    },
  });
}
