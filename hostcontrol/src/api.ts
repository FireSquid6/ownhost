import { Elysia } from "elysia";


export const apiRoutes = new Elysia()
  .get("/api/test", () => {
    return "hello, world!";
  })
