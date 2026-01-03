import { test, expect } from "bun:test";
import { UDPReverseProxyClient } from "../client/udp";
import { UDPReverseProxyServer } from "../server/udp";
import { PortRange } from "../shared/portrange";

// ========== Test Helpers ==========

interface TestSetup {
  server: UDPReverseProxyServer;
  client: UDPReverseProxyClient;
  echoServers: Map<number, any>;
  cleanup: () => void;
}

/**
 * Creates a UDP echo server on the specified port
 */
async function createEchoServer(port: number): Promise<any> {
  return await Bun.udpSocket({
    hostname: "0.0.0.0",
    port,
    socket: {
      data(socket, data, _port, address) {
        socket.send(data, _port, address);
      },
    },
  });
}

/**
 * Sets up a complete test environment with server, client, and echo servers
 */
async function setupTestEnvironment(
  localPorts: number[],
  proxyPorts: number[],
  controlPort: number
): Promise<TestSetup> {
  const echoServers = new Map<number, any>();

  // Create echo servers
  for (const port of localPorts) {
    echoServers.set(port, await createEchoServer(port));
  }

  // Create port range
  const range = new PortRange();
  for (const port of proxyPorts) {
    range.addRange(port, port);
  }

  // Create server
  const server = new UDPReverseProxyServer({
    allowedPorts: range,
    controlPort,
  });

  // Wait for server to be ready
  await Bun.sleep(100);

  // Create client
  const client = new UDPReverseProxyClient({
    remoteAddress: "127.0.0.1",
    remotePort: controlPort,
  });
  await client.start();

  // Open ports
  for (let i = 0; i < localPorts.length; i++) {
    client.openPort(localPorts[i]!, proxyPorts[i]!);
  }

  const cleanup = () => {
    client.stop();
    server.stop();
    for (const echoServer of echoServers.values()) {
      echoServer.close();
    }
  };

  return { server, client, echoServers, cleanup };
}

/**
 * Sends data through the UDP proxy and waits for response
 */
async function sendAndReceive(
  proxyPort: number,
  dataToSend: string | Uint8Array,
  timeout = 2000
): Promise<Uint8Array> {
  return new Promise(async (resolve, reject) => {
    const expectedData = typeof dataToSend === 'string'
      ? new TextEncoder().encode(dataToSend)
      : dataToSend;

    const socket = await Bun.udpSocket({
      port: 0,
      hostname: "0.0.0.0",
      socket: {
        data(socket, data, port, address) {
          socket.close();
          resolve(new Uint8Array(data));
        },
      },
    });

    socket.send(expectedData, proxyPort, "127.0.0.1");

    setTimeout(() => {
      socket.close();
      reject(new Error("Test timeout"));
    }, timeout);
  });
}

/**
 * Compares two Uint8Arrays for equality
 */
function arraysEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

// ========== Tests ==========

test("UDP reverse proxy forwards data correctly with one port", async () => {
  const LOCAL_PORT = 8001;
  const PROXY_PORT = 8002;
  const CONTROL_PORT = 8003;

  const { cleanup } = await setupTestEnvironment(
    [LOCAL_PORT],
    [PROXY_PORT],
    CONTROL_PORT
  );

  await Bun.sleep(200);

  try {
    const testData = "Hello, UDP world!";
    const received = await sendAndReceive(PROXY_PORT, testData);

    expect(new TextDecoder().decode(received)).toBe(testData);
  } finally {
    cleanup();
  }
});

test("UDP multiple concurrent requests on same port", async () => {
  const LOCAL_PORT = 8011;
  const PROXY_PORT = 8012;
  const CONTROL_PORT = 8013;

  const { cleanup } = await setupTestEnvironment(
    [LOCAL_PORT],
    [PROXY_PORT],
    CONTROL_PORT
  );

  await Bun.sleep(200);

  try {
    // Send multiple concurrent requests
    const requests = [
      sendAndReceive(PROXY_PORT, "Request 1"),
      sendAndReceive(PROXY_PORT, "Request 2"),
      sendAndReceive(PROXY_PORT, "Request 3"),
      sendAndReceive(PROXY_PORT, "Request 4"),
      sendAndReceive(PROXY_PORT, "Request 5"),
    ];

    const results = await Promise.all(requests);

    // Each request should get its own data back
    expect(new TextDecoder().decode(results[0])).toBe("Request 1");
    expect(new TextDecoder().decode(results[1])).toBe("Request 2");
    expect(new TextDecoder().decode(results[2])).toBe("Request 3");
    expect(new TextDecoder().decode(results[3])).toBe("Request 4");
    expect(new TextDecoder().decode(results[4])).toBe("Request 5");
  } finally {
    cleanup();
  }
});

test("UDP large data transfers", async () => {
  const LOCAL_PORT = 8021;
  const PROXY_PORT = 8022;
  const CONTROL_PORT = 8023;

  const { cleanup } = await setupTestEnvironment(
    [LOCAL_PORT],
    [PROXY_PORT],
    CONTROL_PORT
  );

  await Bun.sleep(200);

  try {
    // UDP has a practical limit, use 8KB
    const largeData = new Uint8Array(8192);
    for (let i = 0; i < largeData.length; i++) {
      largeData[i] = i % 256;
    }

    const received = await sendAndReceive(PROXY_PORT, largeData, 3000);

    expect(arraysEqual(received, largeData)).toBe(true);
    expect(received.length).toBe(largeData.length);
  } finally {
    cleanup();
  }
});

test("UDP binary data transfers", async () => {
  const LOCAL_PORT = 8031;
  const PROXY_PORT = 8032;
  const CONTROL_PORT = 8033;

  const { cleanup } = await setupTestEnvironment(
    [LOCAL_PORT],
    [PROXY_PORT],
    CONTROL_PORT
  );

  await Bun.sleep(200);

  try {
    // Create binary data with all possible byte values
    const binaryData = new Uint8Array(256);
    for (let i = 0; i < 256; i++) {
      binaryData[i] = i;
    }

    const received = await sendAndReceive(PROXY_PORT, binaryData);

    expect(arraysEqual(received, binaryData)).toBe(true);
  } finally {
    cleanup();
  }
});

test("UDP multiple ports simultaneously", async () => {
  const LOCAL_PORTS = [8041, 8042, 8043];
  const PROXY_PORTS = [8044, 8045, 8046];
  const CONTROL_PORT = 8047;

  const { cleanup } = await setupTestEnvironment(
    LOCAL_PORTS,
    PROXY_PORTS,
    CONTROL_PORT
  );

  await Bun.sleep(200);

  try {
    // Send data to all ports simultaneously
    const requests = [
      sendAndReceive(PROXY_PORTS[0]!, "Port 1 data"),
      sendAndReceive(PROXY_PORTS[1]!, "Port 2 data"),
      sendAndReceive(PROXY_PORTS[2]!, "Port 3 data"),
    ];

    const results = await Promise.all(requests);

    expect(new TextDecoder().decode(results[0])).toBe("Port 1 data");
    expect(new TextDecoder().decode(results[1])).toBe("Port 2 data");
    expect(new TextDecoder().decode(results[2])).toBe("Port 3 data");
  } finally {
    cleanup();
  }
});

test("UDP port closing", async () => {
  const LOCAL_PORT = 8051;
  const PROXY_PORT = 8052;
  const CONTROL_PORT = 8053;

  const { client, cleanup } = await setupTestEnvironment(
    [LOCAL_PORT],
    [PROXY_PORT],
    CONTROL_PORT
  );

  await Bun.sleep(200);

  try {
    // Verify port works before closing
    const beforeClose = await sendAndReceive(PROXY_PORT, "Before close");
    expect(new TextDecoder().decode(beforeClose)).toBe("Before close");

    // Close the port
    client.closePort(LOCAL_PORT);
    await Bun.sleep(200);

    // Try to send - should timeout since no response
    let timedOut = false;
    try {
      await sendAndReceive(PROXY_PORT, "After close", 1000);
    } catch (e) {
      timedOut = true;
    }

    expect(timedOut).toBe(true);
  } finally {
    cleanup();
  }
});

test("UDP rapid send/receive cycles", async () => {
  const LOCAL_PORT = 8061;
  const PROXY_PORT = 8062;
  const CONTROL_PORT = 8063;

  const { cleanup } = await setupTestEnvironment(
    [LOCAL_PORT],
    [PROXY_PORT],
    CONTROL_PORT
  );

  await Bun.sleep(200);

  try {
    // Rapidly send and receive
    const cycles = 10;
    for (let i = 0; i < cycles; i++) {
      const data = `Cycle ${i}`;
      const received = await sendAndReceive(PROXY_PORT, data);
      expect(new TextDecoder().decode(received)).toBe(data);
    }

    // Verify system still works
    const finalTest = await sendAndReceive(PROXY_PORT, "Final test");
    expect(new TextDecoder().decode(finalTest)).toBe("Final test");
  } finally {
    cleanup();
  }
});
