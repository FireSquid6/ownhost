import { describe, test, expect } from "bun:test";
import { db } from "../src/db";
import { usersTable, sessionsTable } from "../src/db/schema";
import { createTestUser, createTestSession } from "./helpers";
import "./setup"; 
import { eq } from "drizzle-orm";

describe("User management", () => {
  test("can create a user", async () => {
    const user = await createTestUser({
      email: "alice@example.com",
    });

    expect(user!.email).toBe("alice@example.com");
    expect(user!.allocatedPorts).toBe(0);
  });

  test("can query users from database", async () => {
    await createTestUser({ email: "bob@example.com" });
    await createTestUser({ email: "charlie@example.com" });

    const users = await db.select().from(usersTable);

    expect(users).toHaveLength(2);
    expect(users.map(u => u.email)).toContain("bob@example.com");
    expect(users.map(u => u.email)).toContain("charlie@example.com");
  });

  test("can create session for user", async () => {
    const user = await createTestUser();
    const session = await createTestSession(user!.id);

    expect(session!.userId).toBe(user!.id);
    expect(session!.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  test("can query sessions with user data", async () => {
    const user = await createTestUser({ email: "dave@example.com" });
    await createTestSession(user!.id);

    const sessions = await db
      .select()
      .from(sessionsTable)
      .innerJoin(usersTable, eq(sessionsTable.userId, usersTable.id));

    expect(sessions).toHaveLength(1);
    expect(sessions[0]!.users.email).toBe("dave@example.com");
  });

  test("database is cleaned between tests", async () => {
    // This test should start with an empty database
    const users = await db.select().from(usersTable);
    expect(users).toHaveLength(0);
  });
});
