import { covenantServer } from "../api";

export default function defineServerControl() {
  covenantServer.defineProcedure("startServer", {
    resources: ({ inputs }) => [`server/${inputs.name}/status`, "server-statuses"],
    procedure: ({ inputs, derived: { manager }, error }) => {
      const [srv, serverErr] = manager.getServer(inputs.name);
      if (serverErr) error(serverErr, 404);

      const [, startErr] = srv!.startServer();
      if (startErr) error(startErr, 500);

      return { success: true };
    },
  });

  covenantServer.defineProcedure("stopServer", {
    resources: ({ inputs }) => [`server/${inputs.name}/status`, "server-statuses"],
    procedure: async ({ inputs, derived: { manager }, error }) => {
      const [srv, serverErr] = manager.getServer(inputs.name);
      if (serverErr) error(serverErr, 404);

      const [, stopErr] = await srv!.stopServer();
      if (stopErr) error(stopErr, 500);

      return { success: true };
    },
  });

  covenantServer.defineProcedure("restartServer", {
    resources: ({ inputs }) => [`server/${inputs.name}/status`, "server-statuses"],
    procedure: async ({ inputs, derived: { manager }, error }) => {
      const [srv, serverErr] = manager.getServer(inputs.name);
      if (serverErr) error(serverErr, 404);

      const [, restartErr] = await srv!.restartServer();
      if (restartErr) error(restartErr, 500);

      return { success: true };
    },
  });

  covenantServer.defineProcedure("sendCommand", {
    resources: () => [],
    procedure: async ({ inputs, derived: { manager }, error }) => {
      const [srv, serverErr] = manager.getServer(inputs.name);
      if (serverErr) error(serverErr, 404);

      const [, cmdErr] = await srv!.sendCommand(inputs.command);
      if (cmdErr) error(cmdErr, 500);

      return { success: true };
    },
  });
}
