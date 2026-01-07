import { Elysia } from "elysia";
import { cookiePlugin } from "./cookie";
import { authPlugin } from "./auth";
import { portsPlugin } from "./ports";



export const app = new Elysia()
  .use(cookiePlugin)
  .use(authPlugin)
  .use(portsPlugin)
