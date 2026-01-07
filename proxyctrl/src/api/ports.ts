import { Elysia, t } from "elysia";
import { authPlugin } from "./auth";
import { db } from "@/db";
import { ownedPorts } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import { canAllocatePort, grantPortToUser, isAddressFull, listProxies, revokePortFromUser } from "@/db/ports";
import { getSessionWithToken } from "@/db/auth";


export const portsPlugin = new Elysia()
  // register a port
  .use(authPlugin)
  .post("/api/ports/register", async ({ forceAuthenticated, body: { address }, status }) => {
    const { user } = await forceAuthenticated();

    if (await isAddressFull(address)) {
      return status(400, "Address is full");
    }

    if (!(await canAllocatePort(user.id))) {
      return status(401, "User doesn't have any more port allocations");
    }

    const port = await grantPortToUser(user.id, address);

    if (!port) {
      return status(500, "Error allocating port");
    }

    return status(200, {
      port: port.port,
      address: port.proxyAddress,
    });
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
  .post("/api/ports/deregister", async ({ forceAuthenticated, body: { port, address }, status }) => {
    const { user } = await forceAuthenticated();

    const deleted = await db
      .delete(ownedPorts)
      .where(and(
        eq(ownedPorts.port, port),
        eq(ownedPorts.proxyAddress, address),
        eq(ownedPorts.userId, user.id),
      ))

    if (deleted.length === 0) {
      return status(401, "You do not own that port");
    }
    if (deleted.length > 1) {
      return status(500, "Multiple copies of the same port deleted");
    }
    return status(204);

  }, {
    body: t.Object({
      address: t.String(),
      port: t.Number(),
    })
  })
  // verify the ownership of ports
  .post("/api/ports/verify-ownership", async ({ status, body: { port, address, token } }) => {
    const session = await getSessionWithToken(token);

    if (!session) {
      return status(401, "Unauthorized");
    }

    const ownerships = await db
      .select()
      .from(ownedPorts)
      .where(and(
        eq(ownedPorts.port, port),
        eq(ownedPorts.proxyAddress, address),
        eq(ownedPorts.userId, session.user.id),
      ));


    if (ownerships.length === 0) {
      return status(200, "Authorized");
    }

    return status(401, "Unauthorized");
  }, {
    body: t.Object({
      port: t.Number(),
      address: t.String(),
      token: t.String(),
    })
  })
  // get all of the machines that have ports
  .get("/api/ports/addresses", async () => {
    return await listProxies();
  })
