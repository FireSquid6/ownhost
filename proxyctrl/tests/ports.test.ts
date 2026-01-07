import { describe, test, expect } from "bun:test";
import { db } from "../src/db";
import { ownedPorts } from "../src/db/schema";
import { createTestUser, createTestProxy } from "./helpers";
import {
  checkIfAddressIsFull,
  checkIfUserCanAllocatePort,
  grantPortToUser,
  revokePortFromUser,
} from "../src/db/ports";
import { eq } from "drizzle-orm";
import "./setup";

describe("Port allocation management", () => {
  describe("checkIfAddressIsFull", () => {
    test("returns false when no ports are allocated", async () => {
      const proxy = await createTestProxy({
        address: "10.0.0.1",
        portStart: 8000,
        portEnd: 8002,
      });

      const isFull = await checkIfAddressIsFull(proxy!.address);
      expect(isFull).toBe(false);
    });

    test("returns false when some ports are allocated", async () => {
      const proxy = await createTestProxy({
        address: "10.0.0.2",
        portStart: 8000,
        portEnd: 8002,
      });
      const user = await createTestUser({ allocatedPorts: 5 });

      await db.insert(ownedPorts).values({
        id: crypto.randomUUID(),
        proxyAddress: proxy!.address,
        port: 8000,
        userId: user!.id,
      });

      const isFull = await checkIfAddressIsFull(proxy!.address);
      expect(isFull).toBe(false);
    });

    test("returns true when all ports are allocated", async () => {
      const proxy = await createTestProxy({
        address: "10.0.0.3",
        portStart: 8000,
        portEnd: 8001,
      });
      const user = await createTestUser({ allocatedPorts: 5 });

      await db.insert(ownedPorts).values([
        {
          id: crypto.randomUUID(),
          proxyAddress: proxy!.address,
          port: 8000,
          userId: user!.id,
        },
        {
          id: crypto.randomUUID(),
          proxyAddress: proxy!.address,
          port: 8001,
          userId: user!.id,
        },
      ]);

      const isFull = await checkIfAddressIsFull(proxy!.address);
      expect(isFull).toBe(true);
    });

    test("throws error for non-existent address", async () => {
      expect(async () => {
        await checkIfAddressIsFull("non-existent");
      }).toThrow("Proxy address non-existent not found");
    });
  });

  describe("checkIfUserCanAllocatePort", () => {
    test("returns false when user has no allocation quota", async () => {
      const user = await createTestUser({ allocatedPorts: 0 });
      const canAllocate = await checkIfUserCanAllocatePort(user!.id);
      expect(canAllocate).toBe(false);
    });

    test("returns false when user has null allocation quota", async () => {
      const user = await createTestUser({ allocatedPorts: null });
      const canAllocate = await checkIfUserCanAllocatePort(user!.id);
      expect(canAllocate).toBe(false);
    });

    test("returns true when user has quota available", async () => {
      const user = await createTestUser({ allocatedPorts: 5 });
      const canAllocate = await checkIfUserCanAllocatePort(user!.id);
      expect(canAllocate).toBe(true);
    });

    test("returns false when user has used all their quota", async () => {
      const user = await createTestUser({ allocatedPorts: 2 });
      const proxy = await createTestProxy();

      await db.insert(ownedPorts).values([
        {
          id: crypto.randomUUID(),
          proxyAddress: proxy!.address,
          port: 8000,
          userId: user!.id,
        },
        {
          id: crypto.randomUUID(),
          proxyAddress: proxy!.address,
          port: 8001,
          userId: user!.id,
        },
      ]);

      const canAllocate = await checkIfUserCanAllocatePort(user!.id);
      expect(canAllocate).toBe(false);
    });

    test("returns true when user has used some but not all quota", async () => {
      const user = await createTestUser({ allocatedPorts: 3 });
      const proxy = await createTestProxy();

      await db.insert(ownedPorts).values({
        id: crypto.randomUUID(),
        proxyAddress: proxy!.address,
        port: 8000,
        userId: user!.id,
      });

      const canAllocate = await checkIfUserCanAllocatePort(user!.id);
      expect(canAllocate).toBe(true);
    });

    test("throws error for non-existent user", async () => {
      expect(async () => {
        await checkIfUserCanAllocatePort("non-existent-user");
      }).toThrow("User non-existent-user not found");
    });
  });

  describe("grantPortToUser", () => {
    test("successfully grants a port to a user", async () => {
      const user = await createTestUser({ allocatedPorts: 5 });
      const proxy = await createTestProxy({
        address: "10.0.0.4",
        portStart: 8000,
        portEnd: 8002,
      });

      const allocation = await grantPortToUser(user!.id, proxy!.address);

      expect(allocation).not.toBeNull();
      expect(allocation?.userId).toBe(user!.id);
      expect(allocation?.proxyAddress).toBe(proxy!.address);
      expect(allocation?.port).toBeGreaterThanOrEqual(8000);
      expect(allocation?.port).toBeLessThanOrEqual(8002);
    });

    test("allocates first available port", async () => {
      const user = await createTestUser({ allocatedPorts: 5 });
      const proxy = await createTestProxy({
        address: "10.0.0.5",
        portStart: 8000,
        portEnd: 8002,
      });

      const allocation1 = await grantPortToUser(user!.id, proxy!.address);
      expect(allocation1?.port).toBe(8000);

      const allocation2 = await grantPortToUser(user!.id, proxy!.address);
      expect(allocation2?.port).toBe(8001);

      const allocation3 = await grantPortToUser(user!.id, proxy!.address);
      expect(allocation3?.port).toBe(8002);
    });

    test("returns null when user has no quota", async () => {
      const user = await createTestUser({ allocatedPorts: 0 });
      const proxy = await createTestProxy();

      const allocation = await grantPortToUser(user!.id, proxy!.address);
      expect(allocation).toBeNull();
    });

    test("returns null when user quota is exceeded", async () => {
      const user = await createTestUser({ allocatedPorts: 1 });
      const proxy = await createTestProxy();

      const allocation1 = await grantPortToUser(user!.id, proxy!.address);
      expect(allocation1).not.toBeNull();

      const allocation2 = await grantPortToUser(user!.id, proxy!.address);
      expect(allocation2).toBeNull();
    });

    test("returns null when address is full", async () => {
      const user = await createTestUser({ allocatedPorts: 5 });
      const proxy = await createTestProxy({
        address: "10.0.0.6",
        portStart: 8000,
        portEnd: 8000, // Only 1 port available
      });

      const allocation1 = await grantPortToUser(user!.id, proxy!.address);
      expect(allocation1).not.toBeNull();

      const allocation2 = await grantPortToUser(user!.id, proxy!.address);
      expect(allocation2).toBeNull();
    });

    test("finds gaps in port allocation", async () => {
      const user = await createTestUser({ allocatedPorts: 5 });
      const proxy = await createTestProxy({
        address: "10.0.0.7",
        portStart: 8000,
        portEnd: 8002,
      });

      // Allocate ports 8000 and 8002, leaving 8001 free
      await db.insert(ownedPorts).values([
        {
          id: crypto.randomUUID(),
          proxyAddress: proxy!.address,
          port: 8000,
          userId: user!.id,
        },
        {
          id: crypto.randomUUID(),
          proxyAddress: proxy!.address,
          port: 8002,
          userId: user!.id,
        },
      ]);

      const allocation = await grantPortToUser(user!.id, proxy!.address);
      expect(allocation?.port).toBe(8001);
    });

    test("throws error for non-existent proxy address", async () => {
      const user = await createTestUser({ allocatedPorts: 5 });

      expect(async () => {
        await grantPortToUser(user!.id, "non-existent-address");
      }).toThrow("Proxy address non-existent-address not found");
    });
  });

  describe("revokePortFromUser", () => {
    test("successfully revokes a port", async () => {
      const user = await createTestUser({ allocatedPorts: 5 });
      const proxy = await createTestProxy();

      const [port] = await db
        .insert(ownedPorts)
        .values({
          id: crypto.randomUUID(),
          proxyAddress: proxy!.address,
          port: 8000,
          userId: user!.id,
        })
        .returning();

      const revoked = await revokePortFromUser(user!.id, port!.id);
      expect(revoked).toBe(true);

      // Check that this specific port was deleted
      const [deletedPort] = await db
        .select()
        .from(ownedPorts)
        .where(eq(ownedPorts.id, port!.id));
      expect(deletedPort).toBeUndefined();
    });

    test("returns false for non-existent port", async () => {
      const user = await createTestUser({ allocatedPorts: 5 });
      const revoked = await revokePortFromUser(user!.id, "non-existent-id");
      expect(revoked).toBe(false);
    });

    test("returns false when port belongs to different user", async () => {
      const user1 = await createTestUser({ allocatedPorts: 5 });
      const user2 = await createTestUser({ allocatedPorts: 5 });
      const proxy = await createTestProxy();

      const [port] = await db
        .insert(ownedPorts)
        .values({
          id: crypto.randomUUID(),
          proxyAddress: proxy!.address,
          port: 8000,
          userId: user1!.id,
        })
        .returning();

      const revoked = await revokePortFromUser(user2!.id, port!.id);
      expect(revoked).toBe(false);

      // Verify this specific port still exists
      const [remainingPort] = await db
        .select()
        .from(ownedPorts)
        .where(eq(ownedPorts.id, port!.id));
      expect(remainingPort).toBeDefined();
      expect(remainingPort!.userId).toBe(user1!.id);
    });

    test("allows user to allocate again after revocation", async () => {
      const user = await createTestUser({ allocatedPorts: 1 });
      const proxy = await createTestProxy();

      const allocation1 = await grantPortToUser(user!.id, proxy!.address);
      expect(allocation1).not.toBeNull();

      // User can't allocate another
      const allocation2 = await grantPortToUser(user!.id, proxy!.address);
      expect(allocation2).toBeNull();

      // Revoke the first allocation
      await revokePortFromUser(user!.id, allocation1!.id);

      // Now user can allocate again
      const allocation3 = await grantPortToUser(user!.id, proxy!.address);
      expect(allocation3).not.toBeNull();
    });
  });

  describe("integration scenarios", () => {
    test("multiple users can share a proxy address", async () => {
      const user1 = await createTestUser({ allocatedPorts: 5 });
      const user2 = await createTestUser({ allocatedPorts: 5 });
      const proxy = await createTestProxy({
        address: "10.0.0.8",
        portStart: 8000,
        portEnd: 8005,
      });

      const allocation1 = await grantPortToUser(user1!.id, proxy!.address);
      const allocation2 = await grantPortToUser(user2!.id, proxy!.address);

      expect(allocation1).not.toBeNull();
      expect(allocation2).not.toBeNull();
      expect(allocation1?.port).not.toBe(allocation2?.port);
    });

    test("full workflow: allocate, check, revoke, reallocate", async () => {
      const user = await createTestUser({ allocatedPorts: 2 });
      const proxy = await createTestProxy({
        address: "10.0.0.9",
        portStart: 8000,
        portEnd: 8001,
      });

      // Allocate first port
      const port1 = await grantPortToUser(user!.id, proxy!.address);
      expect(port1).not.toBeNull();
      expect(await checkIfUserCanAllocatePort(user!.id)).toBe(true);
      expect(await checkIfAddressIsFull(proxy!.address)).toBe(false);

      // Allocate second port
      const port2 = await grantPortToUser(user!.id, proxy!.address);
      expect(port2).not.toBeNull();
      expect(await checkIfUserCanAllocatePort(user!.id)).toBe(false); // User quota full
      expect(await checkIfAddressIsFull(proxy!.address)).toBe(true); // Address full

      // Try to allocate third port (should fail)
      const port3 = await grantPortToUser(user!.id, proxy!.address);
      expect(port3).toBeNull();

      // Revoke first port
      await revokePortFromUser(user!.id, port1!.id);
      expect(await checkIfUserCanAllocatePort(user!.id)).toBe(true);
      expect(await checkIfAddressIsFull(proxy!.address)).toBe(false);

      // Reallocate
      const port4 = await grantPortToUser(user!.id, proxy!.address);
      expect(port4).not.toBeNull();
      expect(port4?.port).toBe(port1?.port); // Should get the same port number back
    });
  });
});
