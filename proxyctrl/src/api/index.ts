import { Elysia } from "elysia";
import { z } from "zod";


export const app = new Elysia()
  .post("/register", () => {

  })
  .post("/validate", () => {

  })
  .post("/frp/auth", () => {
    return {
      reject: false,
      unchange: true,
    }
  })
