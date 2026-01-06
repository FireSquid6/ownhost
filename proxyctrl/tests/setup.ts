import { afterEach } from "bun:test";
import { db } from "../src/db";
import { usersTable, sessionsTable, proxiesTable, ownedPorts } from "../src/db/schema";

// Clean up database after each test
afterEach(async () => {
  await db.delete(ownedPorts);
  await db.delete(sessionsTable);
  await db.delete(usersTable);
  await db.delete(proxiesTable);
});
