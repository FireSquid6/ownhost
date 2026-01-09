import { Elysia } from "elysia";
import type { ServerManager } from "./manager";


const app = new Elysia()
  .state("manager", {} as ServerManager)
  .get("")


export function startApp(manager: ServerManager, port: number) {
  app.store.manager = manager;
  app.listen(port, () => {
    console.log(`App listening on port ${port}`);
  })
}


export type App = typeof app;
