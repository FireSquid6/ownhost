import { Elysia, t } from "elysia";
import { authPlugin } from "./auth";
import { db } from "@/db";
import { ownedPorts } from "@/db/schema";
import { eq } from "drizzle-orm";


export const portsPlugin = new Elysia()
  // register a port
  .use(authPlugin)
  .post("/api/ports/register", () => {
    // check if that address if full

  }, {
    body: t.Object({
      address: t.String(),
    })
  })
  // list all owned ports
  .get("/api/ports/owned", async ({ forceAuthenticated }) => {
    const { user } = await forceAuthenticated();

    const ports = await db
      .select()
      .from(ownedPorts)
      .where(eq(ownedPorts.userId, user.id))

    return ports;
  })
  // deregister a port
  .post("/api/ports/deregister", async ({ forceAuthenticated}) => {
    const { user } = await forceAuthenticated();


  }, {
    body: t.Object({
      address: t.String(),
      port: t.Number(),
    })
  })
  // verify the ownership of ports
  .post("/api/ports/verify-ownership", () => {

  }, {
    body: t.Object({
      port: t.Number(),
      address: t.String(),
      token: t.String(),
    })
  })
  // get all of the machines that have ports
  .get("/api/ports/addresses", () => {

  })
