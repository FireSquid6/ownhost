import { describe, test, expect } from "bun:test";
import { db } from "../src/db";
import { ownedPorts } from "../src/db/schema";
import { createTestUser, createTestProxy } from "./helpers";
import {
  isAddressFull,
  canAllocatePort,
  grantPortToUser,
  revokePortFromUser,
  listProxies,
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

      const isFull = await isAddressFull(proxy!.address);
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

      const isFull = await isAddressFull(proxy!.address);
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

      const isFull = await isAddressFull(proxy!.address);
      expect(isFull).toBe(true);
    });

    test("throws error for non-existent address", async () => {
      expect(async () => {
        await isAddressFull("non-existent");
      }).toThrow("Proxy address non-existent not found");
    });
  });

  describe("checkIfUserCanAllocatePort", () => {
    test("returns false when user has no allocation quota", async () => {
      const user = await createTestUser({ allocatedPorts: 0 });
      const canAllocate = await canAllocatePort(user!.id);
      expect(canAllocate).toBe(false);
    });

    test("returns false when user has null allocation quota", async () => {
      const user = await createTestUser({ allocatedPorts: null });
      const canAllocate = await canAllocatePort(user!.id);
      expect(canAllocate).toBe(false);
    });

    test("returns true when user has quota available", async () => {
      const user = await createTestUser({ allocatedPorts: 5 });
      const canAllocate = await canAllocatePort(user!.id);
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

      const canAllocate = await canAllocatePort(user!.id);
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

      const canAllocate = await canAllocatePort(user!.id);
      expect(canAllocate).toBe(true);
    });

    test("throws error for non-existent user", async () => {
      expect(async () => {
        await canAllocatePort("non-existent-user");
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
      expect(await canAllocatePort(user!.id)).toBe(true);
      expect(await isAddressFull(proxy!.address)).toBe(false);

      // Allocate second port
      const port2 = await grantPortToUser(user!.id, proxy!.address);
      expect(port2).not.toBeNull();
      expect(await canAllocatePort(user!.id)).toBe(false); // User quota full
      expect(await isAddressFull(proxy!.address)).toBe(true); // Address full

      // Try to allocate third port (should fail)
      const port3 = await grantPortToUser(user!.id, proxy!.address);
      expect(port3).toBeNull();

      // Revoke first port
      await revokePortFromUser(user!.id, port1!.id);
      expect(await canAllocatePort(user!.id)).toBe(true);
      expect(await isAddressFull(proxy!.address)).toBe(false);

      // Reallocate
      const port4 = await grantPortToUser(user!.id, proxy!.address);
      expect(port4).not.toBeNull();
      expect(port4?.port).toBe(port1?.port); // Should get the same port number back
    });
  });

  describe("listProxies", () => {
    test("returns proxy with full availability when no ports allocated", async () => {
      const proxy = await createTestProxy({
        address: "10.0.0.10",
        region: "us-west-1",
        portStart: 8000,
        portEnd: 8009,
      });

      const proxies = await listProxies();
      const found = proxies.find(p => p.address === "10.0.0.10");

      expect(found).toBeDefined();
      expect(found!.region).toBe("us-west-1");
      expect(found!.portStart).toBe(8000);
      expect(found!.portEnd).toBe(8009);
      expect(found!.available).toBe(10); // 8000-8009 = 10 ports
    });

    test("returns proxy with reduced availability after allocations", async () => {
      const user = await createTestUser({ allocatedPorts: 5 });
      const proxy = await createTestProxy({
        address: "10.0.0.11",
        portStart: 8000,
        portEnd: 8004,
      });

      // Allocate 2 ports
      await grantPortToUser(user!.id, proxy!.address);
      await grantPortToUser(user!.id, proxy!.address);

      const proxies = await listProxies();
      const found = proxies.find(p => p.address === "10.0.0.11");

      expect(found).toBeDefined();
      expect(found!.available).toBe(3); // 5 total - 2 allocated = 3 available
    });

    test("returns proxy with zero availability when full", async () => {
      const user = await createTestUser({ allocatedPorts: 5 });
      const proxy = await createTestProxy({
        address: "10.0.0.12",
        portStart: 8000,
        portEnd: 8001,
      });

      // Fill all ports
      await grantPortToUser(user!.id, proxy!.address);
      await grantPortToUser(user!.id, proxy!.address);

      const proxies = await listProxies();
      const found = proxies.find(p => p.address === "10.0.0.12");

      expect(found).toBeDefined();
      expect(found!.available).toBe(0);
    });

    test("returns multiple proxies with correct availability", async () => {
      const user = await createTestUser({ allocatedPorts: 10 });

      const proxy1 = await createTestProxy({
        address: "10.0.0.13",
        region: "us-east-1",
        portStart: 8000,
        portEnd: 8004,
      });

      const proxy2 = await createTestProxy({
        address: "10.0.0.14",
        region: "eu-west-1",
        portStart: 9000,
        portEnd: 9002,
      });

      // Allocate 2 ports on proxy1
      await grantPortToUser(user!.id, proxy1!.address);
      await grantPortToUser(user!.id, proxy1!.address);

      // Allocate 1 port on proxy2
      await grantPortToUser(user!.id, proxy2!.address);

      const proxies = await listProxies();

      const p1 = proxies.find(p => p.address === "10.0.0.13");
      const p2 = proxies.find(p => p.address === "10.0.0.14");

      expect(p1).toBeDefined();
      expect(p1!.available).toBe(3); // 5 total - 2 allocated
      expect(p1!.region).toBe("us-east-1");

      expect(p2).toBeDefined();
      expect(p2!.available).toBe(2); // 3 total - 1 allocated
      expect(p2!.region).toBe("eu-west-1");
    });
  });
});
