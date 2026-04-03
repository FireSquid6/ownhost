import { CovenantReactClient } from "@covenant-rpc/react";
import { httpClientToServer, httpClientToSidekick } from "@covenant-rpc/client/interfaces/http";
import { covenant } from "../../covenant";

const wsOrigin = window.location.origin.replace("http", "ws");

export const covenantClient = new CovenantReactClient(covenant, {
  serverConnection: httpClientToServer(`${window.location.origin}/api/covenant`, {}),
  sidekickConnection: httpClientToSidekick(`${wsOrigin}/socket`),
});
