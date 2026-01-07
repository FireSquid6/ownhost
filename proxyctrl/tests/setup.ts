import { afterEach } from "bun:test";
import { sql } from "drizzle-orm";
import { db } from "../src/db";
import { usersTable, sessionsTable, proxiesTable, ownedPorts, resetTable } from "../src/db/schema";

// Clean up database after each test
afterEach(async () => {
  // Use TRUNCATE for faster cleanup and to reset sequences
  // CASCADE handles foreign key constraints
  await db.execute(sql`TRUNCATE TABLE ${ownedPorts} CASCADE`);
  await db.execute(sql`TRUNCATE TABLE ${resetTable} CASCADE`);
  await db.execute(sql`TRUNCATE TABLE ${sessionsTable} CASCADE`);
  await db.execute(sql`TRUNCATE TABLE ${usersTable} CASCADE`);
  await db.execute(sql`TRUNCATE TABLE ${proxiesTable} CASCADE`);
});
