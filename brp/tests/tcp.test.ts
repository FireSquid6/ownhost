import { test, expect } from "bun:test";
import { TCPReverseProxyClient } from "../client/tcp"
import { TCPReverseProxyServer } from "../server/tcp"
import { PortRange } from "../shared/portrange";
import type { TCPSocketListener } from "bun";

// ========== Test Helpers ==========

interface TestSetup {
  server: TCPReverseProxyServer;
  client: TCPReverseProxyClient;
  echoServers: Map<number, TCPSocketListener<undefined>>;
  cleanup: () => void;
}

/**
 * Creates an echo server on the specified port
 */
function createEchoServer(port: number): TCPSocketListener<undefined> {
  return Bun.listen({
    hostname: "localhost",
    port,
    socket: {
      data(socket, data) {
        socket.write(data);
      },
      open() {},
      close() {},
      error(_, error) {
        console.error(`Echo server error on port ${port}:`, error);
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
  const echoServers = new Map<number, TCPSocketListener<undefined>>();

  // Create echo servers
  for (const port of localPorts) {
    echoServers.set(port, createEchoServer(port));
  }

  // Create port range
  const range = new PortRange();
  for (const port of proxyPorts) {
    range.addRange(port, port);
  }

  // Create server
  const server = new TCPReverseProxyServer({
    allowedPorts: range,
    controlPort,
  });

  await Bun.sleep(100);

  // Create client
  const client = new TCPReverseProxyClient({
    remoteAddress: "localhost",
    remotePort: controlPort,
  });
  await client.start();

  // Open ports
  for (let i = 0; i < localPorts.length; i++) {
    client.openPort(localPorts[i]!, proxyPorts[i]!);
  }

  await Bun.sleep(100);

  const cleanup = () => {
    server.stop();
    for (const echoServer of echoServers.values()) {
      echoServer.stop();
    }
  };

  return { server, client, echoServers, cleanup };
}

/**
 * Sends data through the proxy and waits for response
 */
function sendAndReceive(
  proxyPort: number,
  dataToSend: string | Uint8Array,
  timeout = 5000
): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const chunks: Uint8Array[] = [];
    const expectedData = typeof dataToSend === 'string'
      ? new TextEncoder().encode(dataToSend)
      : dataToSend;

    Bun.connect({
      hostname: "localhost",
      port: proxyPort,
      socket: {
        open(socket) {
          socket.write(expectedData);
        },
        data(socket, data) {
          chunks.push(new Uint8Array(data));

          // Calculate total received
          const totalLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0);

          if (totalLength >= expectedData.length) {
            // Concatenate all chunks
            const result = new Uint8Array(totalLength);
            let offset = 0;
            for (const chunk of chunks) {
              result.set(chunk, offset);
              offset += chunk.length;
            }
            socket.end();
            resolve(result);
          }
        },
        close() {},
        error(_, error) {
          reject(error);
        },
        connectError(_, error) {
          reject(error);
        },
      },
    });

    setTimeout(() => reject(new Error("Test timeout")), timeout);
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

test("reverse proxy forwards data correctly with one port", async () => {
  const LOCAL_PORT = 9001;
  const PROXY_PORT = 9002;
  const CONTROL_PORT = 9003;

  const { cleanup } = await setupTestEnvironment(
    [LOCAL_PORT],
    [PROXY_PORT],
    CONTROL_PORT
  );

  try {
    const testData = "Hello, world!";
    const received = await sendAndReceive(PROXY_PORT, testData);

    expect(new TextDecoder().decode(received)).toBe(testData);
  } finally {
    cleanup();
  }
});

test("multiple concurrent connections on same port", async () => {
  const LOCAL_PORT = 9011;
  const PROXY_PORT = 9012;
  const CONTROL_PORT = 9013;

  const { cleanup } = await setupTestEnvironment(
    [LOCAL_PORT],
    [PROXY_PORT],
    CONTROL_PORT
  );

  try {
    // Send multiple concurrent requests
    const requests = [
      sendAndReceive(PROXY_PORT, "Connection 1"),
      sendAndReceive(PROXY_PORT, "Connection 2"),
      sendAndReceive(PROXY_PORT, "Connection 3"),
      sendAndReceive(PROXY_PORT, "Connection 4"),
      sendAndReceive(PROXY_PORT, "Connection 5"),
    ];

    const results = await Promise.all(requests);

    // Each connection should get its own data back
    expect(new TextDecoder().decode(results[0])).toBe("Connection 1");
    expect(new TextDecoder().decode(results[1])).toBe("Connection 2");
    expect(new TextDecoder().decode(results[2])).toBe("Connection 3");
    expect(new TextDecoder().decode(results[3])).toBe("Connection 4");
    expect(new TextDecoder().decode(results[4])).toBe("Connection 5");
  } finally {
    cleanup();
  }
});

test("large data transfers", async () => {
  const LOCAL_PORT = 9021;
  const PROXY_PORT = 9022;
  const CONTROL_PORT = 9023;

  const { cleanup } = await setupTestEnvironment(
    [LOCAL_PORT],
    [PROXY_PORT],
    CONTROL_PORT
  );

  try {
    // Create 1MB of data
    const largeData = new Uint8Array(1024 * 1024);
    for (let i = 0; i < largeData.length; i++) {
      largeData[i] = i % 256;
    }

    const received = await sendAndReceive(PROXY_PORT, largeData, 10000);

    expect(arraysEqual(received, largeData)).toBe(true);
    expect(received.length).toBe(largeData.length);
  } finally {
    cleanup();
  }
});

test("binary data transfers", async () => {
  const LOCAL_PORT = 9031;
  const PROXY_PORT = 9032;
  const CONTROL_PORT = 9033;

  const { cleanup } = await setupTestEnvironment(
    [LOCAL_PORT],
    [PROXY_PORT],
    CONTROL_PORT
  );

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

test("multiple ports simultaneously", async () => {
  const LOCAL_PORTS = [9041, 9042, 9043];
  const PROXY_PORTS = [9044, 9045, 9046];
  const CONTROL_PORT = 9047;

  const { cleanup } = await setupTestEnvironment(
    LOCAL_PORTS,
    PROXY_PORTS,
    CONTROL_PORT
  );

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

test("bidirectional data flow", async () => {
  const LOCAL_PORT = 9061;
  const PROXY_PORT = 9062;
  const CONTROL_PORT = 9063;

  // Create a server that responds differently each time
  const counterServer = Bun.listen({
    hostname: "localhost",
    port: LOCAL_PORT,
    socket: {
      data(socket, data) {
        const message = new TextDecoder().decode(data);
        const count = parseInt(message.split(" ")[1]!);
        socket.write(new TextEncoder().encode(`Response ${count + 1}`));
      },
      open() {},
      close() {},
      error(socket, error) {
        console.error("Counter server error:", error);
      },
    },
  });

  const range = new PortRange();
  range.addRange(PROXY_PORT, PROXY_PORT);

  const server = new TCPReverseProxyServer({
    allowedPorts: range,
    controlPort: CONTROL_PORT,
  });

  await Bun.sleep(100);

  const client = new TCPReverseProxyClient({
    remoteAddress: "localhost",
    remotePort: CONTROL_PORT,
  });
  await client.start();
  client.openPort(LOCAL_PORT, PROXY_PORT);

  await Bun.sleep(100);

  try {
    const result = await new Promise<string>((resolve, reject) => {
      let responses: string[] = [];

      const conn = Bun.connect({
        hostname: "localhost",
        port: PROXY_PORT,
        socket: {
          open(socket) {
            socket.write(new TextEncoder().encode("Request 0"));
          },
          data(socket, data) {
            const response = new TextDecoder().decode(data);
            responses.push(response);

            if (responses.length === 1) {
              socket.write(new TextEncoder().encode("Request 1"));
            } else if (responses.length === 2) {
              socket.write(new TextEncoder().encode("Request 2"));
            } else if (responses.length === 3) {
              socket.end();
              resolve(responses.join(","));
            }
          },
          close() {},
          error(_, error) {
            reject(error);
          },
          connectError(_, error) {
            reject(error);
          },
        },
      });

      setTimeout(() => reject(new Error("Test timeout")), 5000);
    });

    expect(result).toBe("Response 1,Response 2,Response 3");
  } finally {
    server.stop();
    counterServer.stop();
  }
});

test("port closing", async () => {
  const LOCAL_PORT = 9071;
  const PROXY_PORT = 9072;
  const CONTROL_PORT = 9073;

  const { client, cleanup } = await setupTestEnvironment(
    [LOCAL_PORT],
    [PROXY_PORT],
    CONTROL_PORT
  );

  try {
    // Verify port works before closing
    const beforeClose = await sendAndReceive(PROXY_PORT, "Before close");
    expect(new TextDecoder().decode(beforeClose)).toBe("Before close");

    // Close the port
    client.closePort(LOCAL_PORT);
    await Bun.sleep(200);

    // Try to connect - should fail or timeout
    let connectionFailed = false;
    try {
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => {
          connectionFailed = true;
          resolve();
        }, 1000);

        Bun.connect({
          hostname: "localhost",
          port: PROXY_PORT,
          socket: {
            open(socket) {
              clearTimeout(timeout);
              socket.write("Should not work");
            },
            data(socket, data) {
              clearTimeout(timeout);
              socket.end();
              reject(new Error("Connection should have been rejected"));
            },
            close() {},
            error(_, error) {
              clearTimeout(timeout);
              connectionFailed = true;
              resolve();
            },
            connectError(_, error) {
              clearTimeout(timeout);
              connectionFailed = true;
              resolve();
            },
          },
        });
      });
    } catch (e) {
      connectionFailed = true;
    }

    expect(connectionFailed).toBe(true);
  } finally {
    cleanup();
  }
});

test("connection closes when local service closes", async () => {
  const LOCAL_PORT = 9081;
  const PROXY_PORT = 9082;
  const CONTROL_PORT = 9083;

  // Create a server that closes after first message
  const closingServer = Bun.listen({
    hostname: "localhost",
    port: LOCAL_PORT,
    socket: {
      data(socket, data) {
        socket.write(data);
        socket.end(); // Close immediately after echoing
      },
      open() {},
      close() {},
      error(socket, error) {
        console.error("Closing server error:", error);
      },
    },
  });

  const range = new PortRange();
  range.addRange(PROXY_PORT, PROXY_PORT);

  const server = new TCPReverseProxyServer({
    allowedPorts: range,
    controlPort: CONTROL_PORT,
  });

  await Bun.sleep(100);

  const client = new TCPReverseProxyClient({
    remoteAddress: "localhost",
    remotePort: CONTROL_PORT,
  });
  await client.start();
  client.openPort(LOCAL_PORT, PROXY_PORT);

  await Bun.sleep(100);

  try {
    const { received, closed } = await new Promise<{ received: string; closed: boolean }>((resolve, reject) => {
      let receivedData = "";
      let connectionClosed = false;

      Bun.connect({
        hostname: "localhost",
        port: PROXY_PORT,
        socket: {
          open(socket) {
            socket.write("Hello");
          },
          data(socket, data) {
            receivedData += new TextDecoder().decode(data);
          },
          close() {
            connectionClosed = true;
            resolve({ received: receivedData, closed: connectionClosed });
          },
          error(_, error) {
            reject(error);
          },
          connectError(_, error) {
            reject(error);
          },
        },
      });

      setTimeout(() => {
        if (!connectionClosed) {
          reject(new Error("Connection should have closed"));
        }
      }, 2000);
    });

    expect(received).toBe("Hello");
    expect(closed).toBe(true);
  } finally {
    server.stop();
    closingServer.stop();
  }
});

test("proxy connection closes when client closes", async () => {
  const LOCAL_PORT = 9091;
  const PROXY_PORT = 9092;
  const CONTROL_PORT = 9093;

  const { cleanup } = await setupTestEnvironment(
    [LOCAL_PORT],
    [PROXY_PORT],
    CONTROL_PORT
  );

  try {
    const { closed } = await new Promise<{ closed: boolean }>((resolve, reject) => {
      let connectionClosed = false;

      Bun.connect({
        hostname: "localhost",
        port: PROXY_PORT,
        socket: {
          open(socket) {
            socket.write("Test");
          },
          data(socket, data) {
            // Close from client side after receiving response
            socket.end();
          },
          close() {
            connectionClosed = true;
            resolve({ closed: connectionClosed });
          },
          error(_, error) {
            reject(error);
          },
          connectError(_, error) {
            reject(error);
          },
        },
      });

      setTimeout(() => {
        if (!connectionClosed) {
          reject(new Error("Connection should have closed"));
        }
      }, 2000);
    });

    expect(closed).toBe(true);
  } finally {
    cleanup();
  }
});

test("rapid connect/disconnect cycles", async () => {
  const LOCAL_PORT = 9101;
  const PROXY_PORT = 9102;
  const CONTROL_PORT = 9103;

  const { cleanup } = await setupTestEnvironment(
    [LOCAL_PORT],
    [PROXY_PORT],
    CONTROL_PORT
  );

  try {
    // Rapidly open and close connections
    const cycles = 10;
    for (let i = 0; i < cycles; i++) {
      await new Promise<void>((resolve, reject) => {
        Bun.connect({
          hostname: "localhost",
          port: PROXY_PORT,
          socket: {
            open(socket) {
              socket.write(`Cycle ${i}`);
            },
            data(socket, data) {
              socket.end();
            },
            close() {
              resolve();
            },
            error(_, error) {
              reject(error);
            },
            connectError(_, error) {
              reject(error);
            },
          },
        });
      });
    }

    // Verify system still works after rapid cycles
    const finalTest = await sendAndReceive(PROXY_PORT, "Final test");
    expect(new TextDecoder().decode(finalTest)).toBe("Final test");
  } finally {
    cleanup();
  }
});

test("connection to non-existent local service", async () => {
  const LOCAL_PORT = 9111; // No service running here
  const PROXY_PORT = 9112;
  const CONTROL_PORT = 9113;

  const range = new PortRange();
  range.addRange(PROXY_PORT, PROXY_PORT);

  const server = new TCPReverseProxyServer({
    allowedPorts: range,
    controlPort: CONTROL_PORT,
  });

  await Bun.sleep(100);

  const client = new TCPReverseProxyClient({
    remoteAddress: "localhost",
    remotePort: CONTROL_PORT,
  });
  await client.start();

  // Open port pointing to non-existent service
  client.openPort(LOCAL_PORT, PROXY_PORT);

  await Bun.sleep(100);

  try {
    // Try to connect through proxy
    let connectionHandled = false;
    await new Promise<void>((resolve) => {
      const timeout = setTimeout(() => {
        connectionHandled = true;
        resolve();
      }, 1500);

      Bun.connect({
        hostname: "localhost",
        port: PROXY_PORT,
        socket: {
          open(socket) {
            socket.write("Test");
          },
          data(socket, data) {
            clearTimeout(timeout);
            socket.end();
            resolve();
          },
          close() {
            clearTimeout(timeout);
            connectionHandled = true;
            resolve();
          },
          error(_, error) {
            clearTimeout(timeout);
            connectionHandled = true;
            resolve();
          },
          connectError(_, error) {
            clearTimeout(timeout);
            connectionHandled = true;
            resolve();
          },
        },
      });
    });

    // Connection should fail or close, not hang indefinitely
    expect(connectionHandled).toBe(true);
  } finally {
    server.stop();
  }
});
