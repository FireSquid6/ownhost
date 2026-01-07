import { db } from "../src/db";
import { usersTable, sessionsTable, proxiesTable } from "../src/db/schema";

export async function createTestUser(overrides: Partial<typeof usersTable.$inferInsert> = {}) {
  const defaultUser = {
    id: crypto.randomUUID(),
    email: `test-${Date.now()}@example.com`,
    hashedPassword: "hashedpassword123",
    allocatedPorts: 0,
    verified: false,
    ...overrides,
  };

  const [user] = await db.insert(usersTable).values(defaultUser).returning();
  return user;
}

export async function createTestSession(userId: string, overrides: Partial<typeof sessionsTable.$inferInsert> = {}) {
  const defaultSession = {
    token: crypto.randomUUID(),
    userId,
    expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), // 30 days
    ...overrides,
  };

  const [session] = await db.insert(sessionsTable).values(defaultSession).returning();
  return session;
}

export async function createTestProxy(overrides: Partial<typeof proxiesTable.$inferInsert> = {}) {
  const defaultProxy = {
    address: `192.168.1.${Math.floor(Math.random() * 255)}`,
    region: "us-east-1",
    portStart: 8000,
    portEnd: 8009,
    ...overrides,
  };

  const [proxy] = await db.insert(proxiesTable).values(defaultProxy).returning();
  return proxy;
}
