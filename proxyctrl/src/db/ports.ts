import { db } from "./index";
import { proxiesTable, ownedPorts, usersTable } from "./schema";
import { eq, and, count } from "drizzle-orm";
import type { OwnedPort, StoredProxy } from "./schema"

// this is just a row in the proxiesTable with the additional
// property listing the number available
export type ProxyListing = StoredProxy & { available: number };

/**
 * Check if all ports in the address's range are allocated
 * @param address - The proxy address to check
 * @returns true if the address is full (all ports allocated), false otherwise
 */
export async function isAddressFull(address: string): Promise<boolean> {
  // Get the proxy configuration
  const [proxy] = await db
    .select()
    .from(proxiesTable)
    .where(eq(proxiesTable.address, address));

  if (!proxy) {
    throw new Error(`Proxy address ${address} not found`);
  }

  // Count how many ports are currently allocated
  const [result] = await db
    .select({ count: count() })
    .from(ownedPorts)
    .where(eq(ownedPorts.proxyAddress, address));

  const allocatedCount = result?.count ?? 0;
  const totalPorts = proxy.portEnd - proxy.portStart + 1;

  return allocatedCount >= totalPorts;
}

/**
 * Check if a user can allocate another port
 * @param userId - The user ID to check
 * @returns true if the user can allocate more ports, false otherwise
 */
export async function canAllocatePort(userId: string): Promise<boolean> {
  // Get the user's allocation limit
  const [user] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.id, userId));

  if (!user) {
    throw new Error(`User ${userId} not found`);
  }

  // If allocatedPorts is null or undefined, treat as 0 limit
  if (user.allocatedPorts == null) {
    return false;
  }

  // Count how many ports the user currently owns
  const [result] = await db
    .select({ count: count() })
    .from(ownedPorts)
    .where(eq(ownedPorts.userId, userId));

  const currentPorts = result?.count ?? 0;

  return currentPorts < user.allocatedPorts;
}

/**
 * Grant a new port on an address to a user
 * @param userId - The user ID to grant the port to
 * @param address - The proxy address to allocate from
 * @returns The allocated port information, or null if allocation failed
 */
export async function grantPortToUser(
  userId: string,
  address: string
): Promise<OwnedPort | null> {
  // Check if user can allocate another port
  const canAllocate = await canAllocatePort(userId);
  if (!canAllocate) {
    return null;
  }

  // Check if address has available ports
  const isFull = await isAddressFull(address);
  if (isFull) {
    return null;
  }

  // Get the proxy configuration
  const [proxy] = await db
    .select()
    .from(proxiesTable)
    .where(eq(proxiesTable.address, address));

  if (!proxy) {
    throw new Error(`Proxy address ${address} not found`);
  }

  // Get all currently allocated ports for this address
  const allocatedPorts = await db
    .select({ port: ownedPorts.port })
    .from(ownedPorts)
    .where(eq(ownedPorts.proxyAddress, address));

  const allocatedPortNumbers = new Set(allocatedPorts.map(p => p.port));

  // Find the first available port in the range
  let availablePort: number | null = null;
  for (let port = proxy.portStart; port <= proxy.portEnd; port++) {
    if (!allocatedPortNumbers.has(port)) {
      availablePort = port;
      break;
    }
  }

  if (availablePort === null) {
    return null;
  }

  // Allocate the port
  const [allocated] = await db
    .insert(ownedPorts)
    .values({
      id: crypto.randomUUID(),
      proxyAddress: address,
      port: availablePort,
      userId,
    })
    .returning();

  return allocated;
}

/**
 * Revoke a port from a user
 * @param userId - The user ID who owns the port
 * @param portId - The ID of the port allocation to revoke
 * @returns true if the port was revoked, false if not found or not owned by user
 */
export async function revokePortFromUser(
  userId: string,
  portId: string
): Promise<boolean> {
  const result = await db
    .delete(ownedPorts)
    .where(and(eq(ownedPorts.id, portId), eq(ownedPorts.userId, userId)))
    .returning();

  return result.length > 0;
}


/**
 * List all proxies with their availability information
 * @returns Array of proxies with available port counts
 */
export async function listProxies(): Promise<ProxyListing[]> {
  // Get all proxies
  const proxies = await db.select().from(proxiesTable);

  // For each proxy, calculate available ports
  const listings = await Promise.all(
    proxies.map(async (proxy) => {
      // Count allocated ports for this proxy
      const [result] = await db
        .select({ count: count() })
        .from(ownedPorts)
        .where(eq(ownedPorts.proxyAddress, proxy.address));

      const allocatedCount = result?.count ?? 0;
      const totalPorts = proxy.portEnd - proxy.portStart + 1;
      const available = totalPorts - allocatedCount;

      return {
        ...proxy,
        available,
      };
    })
  );

  return listings;
}
