import { Elysia } from "elysia";
import { z } from "zod";

// DB is imported here--this probably needs to be different for each
// environment (prod, dev, test)
//
// also need to make sure it's migrated properly
import { db } from "@/db";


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
