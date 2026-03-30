import { covenantServer } from "../api";

export default function defineServerManagement() {
  covenantServer.defineProcedure("getServers", {
    resources: () => ["servers"],
    procedure: ({ derived: { manager } }) => {
      return { servers: manager.getServerNames() };
    },
  });

  covenantServer.defineProcedure("getTemplates", {
    resources: () => ["templates"],
    procedure: ({ derived: { manager } }) => {
      return { templates: manager.getTemplateNames() };
    },
  });

  covenantServer.defineProcedure("createServer", {
    resources: () => ["servers"],
    procedure: async ({ inputs, derived: { manager }, error }) => {
      const [, err] = await manager.create(inputs.name, inputs.template);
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
