import { CovenantClient } from "@covenant-rpc/client";
import { httpClientToServer, httpClientToSidekick } from "@covenant-rpc/client/interfaces/http";
import { covenant } from "../../covenant";

const wsOrigin = window.location.origin.replace(/^http/, "ws");

export const covenantClient = new CovenantClient(covenant, {
  serverConnection: httpClientToServer("/api/covenant", {}),
  sidekickConnection: httpClientToSidekick(`${wsOrigin}/socket`),
});
