import { test, expect, describe, beforeEach, afterEach } from "bun:test";
import { TCPReverseProxyServer } from "../server/tcp";
import { TCPReverseProxyClient } from "../client/tcp";
import { UDPReverseProxyServer } from "../server/udp";
import { UDPReverseProxyClient } from "../client/udp";
import { PortRange } from "../shared/portrange";
import type { CheckAuthentication } from "../server/handler";

// Helper to wait for async operations
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

describe("TCP Authentication", () => {
  let server: TCPReverseProxyServer;
  let client: TCPReverseProxyClient;
  let echoServer: any;

  const controlPort = 7001;
  const proxyPort = 7002;
  const localPort = 7003;

  beforeEach(async () => {
    // Create a simple echo server
    echoServer = Bun.listen({
      hostname: "localhost",
      port: localPort,
      socket: {
        data(socket, data) {
          socket.write(data);
        },
        open() {},
        close() {},
      },
    });
  });

  afterEach(() => {
    if (server) server.stop();
    if (client) client.stop();
    if (echoServer) echoServer.stop();
  });

  test("opens port without auth when server doesn't require it", async () => {
    const portRange = new PortRange();
    portRange.addRange(7000, 8000);

    server = new TCPReverseProxyServer({
      controlPort,
      allowedPorts: portRange,
    });

    client = new TCPReverseProxyClient({
      remoteAddress: "localhost",
      remotePort: controlPort,
    });

    await client.start();
    await wait(50);

    // Open port without token
    client.openPort(localPort, proxyPort);
    await wait(100);

    // Try to connect
    const testSocket = await Bun.connect({
      hostname: "localhost",
      port: proxyPort,
      socket: {
        data() {},
        open() {},
        close() {},
      },
    });

    const testData = new Uint8Array([1, 2, 3, 4, 5]);
    testSocket.write(testData);

    await wait(100);
    testSocket.end();
  });

  test("opens port with auth when server doesn't require it", async () => {
    const portRange = new PortRange();
    portRange.addRange(7000, 8000);

    server = new TCPReverseProxyServer({
      controlPort,
      allowedPorts: portRange,
    });

    client = new TCPReverseProxyClient({
      remoteAddress: "localhost",
      remotePort: controlPort,
    });

    await client.start();
    await wait(50);

    // Open port with token (should be ignored by server)
    client.openPort(localPort, proxyPort, "some-token");
    await wait(100);

    // Try to connect
    const testSocket = await Bun.connect({
      hostname: "localhost",
      port: proxyPort,
      socket: {
        data() {},
        open() {},
        close() {},
      },
    });

    const testData = new Uint8Array([1, 2, 3, 4, 5]);
    testSocket.write(testData);

    await wait(100);
    testSocket.end();
  });

  test("rejects port opening without auth when server requires it", async () => {
    const portRange = new PortRange();
    portRange.addRange(7000, 8000);

    const checkAuth: CheckAuthentication = async (token: string, port: number) => {
      return token === "valid-token";
    };

    server = new TCPReverseProxyServer({
      controlPort,
      allowedPorts: portRange,
      checkAuthentication: checkAuth,
    });

    let errorReceived = false;
    let errorMessage = "";

    client = new TCPReverseProxyClient({
      remoteAddress: "localhost",
      remotePort: controlPort,
      onError: (err) => {
        errorReceived = true;
        errorMessage = err;
      },
    });

    await client.start();
    await wait(50);

    // Try to open port without token
    client.openPort(localPort, proxyPort);
    await wait(100);

    expect(errorReceived).toBe(true);
    expect(errorMessage).toContain("authentication token is required");
  });

  test("rejects port opening with invalid auth token", async () => {
    const portRange = new PortRange();
    portRange.addRange(7000, 8000);

    const checkAuth: CheckAuthentication = async (token: string, port: number) => {
      return token === "valid-token";
    };

    server = new TCPReverseProxyServer({
      controlPort,
      allowedPorts: portRange,
      checkAuthentication: checkAuth,
    });

    let errorReceived = false;
    let errorMessage = "";

    client = new TCPReverseProxyClient({
      remoteAddress: "localhost",
      remotePort: controlPort,
      onError: (err) => {
        errorReceived = true;
        errorMessage = err;
      },
    });

    await client.start();
    await wait(50);

    // Try to open port with invalid token
    client.openPort(localPort, proxyPort, "invalid-token");
    await wait(100);

    expect(errorReceived).toBe(true);
    expect(errorMessage).toContain("Authentication failed");
  });

  test("opens port with valid auth token", async () => {
    const portRange = new PortRange();
    portRange.addRange(7000, 8000);

    const checkAuth: CheckAuthentication = async (token: string, port: number) => {
      return token === "valid-token";
    };

    server = new TCPReverseProxyServer({
      controlPort,
      allowedPorts: portRange,
      checkAuthentication: checkAuth,
    });

    let errorReceived = false;

    client = new TCPReverseProxyClient({
      remoteAddress: "localhost",
      remotePort: controlPort,
      onError: () => {
        errorReceived = true;
      },
    });

    await client.start();
    await wait(50);

    // Open port with valid token
    client.openPort(localPort, proxyPort, "valid-token");
    await wait(100);

    expect(errorReceived).toBe(false);

    // Verify connection works
    const testSocket = await Bun.connect({
      hostname: "localhost",
      port: proxyPort,
      socket: {
        data() {},
        open() {},
        close() {},
      },
    });

    const testData = new Uint8Array([1, 2, 3, 4, 5]);
    testSocket.write(testData);

    await wait(100);
    testSocket.end();
  });

  test("validates token based on port number", async () => {
    const portRange = new PortRange();
    portRange.addRange(7000, 8000);

    const checkAuth: CheckAuthentication = async (token: string, port: number) => {
      // Only allow port 7002 with this token
      return token === "port-7002-token" && port === 7002;
    };

    server = new TCPReverseProxyServer({
      controlPort,
      allowedPorts: portRange,
      checkAuthentication: checkAuth,
    });

    let errorCount = 0;

    client = new TCPReverseProxyClient({
      remoteAddress: "localhost",
      remotePort: controlPort,
      onError: () => {
        errorCount++;
      },
    });

    await client.start();
    await wait(50);

    // Try to open wrong port with token (should fail)
    client.openPort(localPort, 7004, "port-7002-token");
    await wait(100);

    expect(errorCount).toBe(1);

    // Open correct port with token (should succeed)
    client.openPort(localPort, proxyPort, "port-7002-token");
    await wait(100);

    expect(errorCount).toBe(1); // No new errors
  });
});

describe("UDP Authentication", () => {
  let server: UDPReverseProxyServer;
  let client: UDPReverseProxyClient;
  let echoServer: any;

  const controlPort = 7101;
  const proxyPort = 7102;
  const localPort = 7103;

  beforeEach(async () => {
    // Create a simple UDP echo server
    echoServer = await Bun.udpSocket({
      hostname: "0.0.0.0",
      port: localPort,
      socket: {
        data(socket, data, port, address) {
          socket.send(data, port, address);
        },
      },
    });
  });

  afterEach(() => {
    if (server) server.stop();
    if (client) client.stop();
    if (echoServer) echoServer.close();
  });

  test("opens port without auth when server doesn't require it", async () => {
    const portRange = new PortRange();
    portRange.addRange(7100, 7200);

    server = new UDPReverseProxyServer({
      controlPort,
      allowedPorts: portRange,
    });

    client = new UDPReverseProxyClient({
      remoteAddress: "127.0.0.1",
      remotePort: controlPort,
    });

    await client.start();
    await wait(50);

    client.openPort(localPort, proxyPort);
    await wait(100);

    // Send data through proxy
    const testSocket = await Bun.udpSocket({
      hostname: "0.0.0.0",
      port: 0,
      socket: {
        data() {},
      },
    });

    const testData = new Uint8Array([1, 2, 3, 4, 5]);
    testSocket.send(testData, proxyPort, "127.0.0.1");

    await wait(100);
    testSocket.close();
  });

  test("rejects port opening without auth when server requires it", async () => {
    const portRange = new PortRange();
    portRange.addRange(7100, 7200);

    const checkAuth: CheckAuthentication = async (token: string, port: number) => {
      return token === "valid-udp-token";
    };

    server = new UDPReverseProxyServer({
      controlPort,
      allowedPorts: portRange,
      checkAuthentication: checkAuth,
    });

    let errorReceived = false;
    let errorMessage = "";

    client = new UDPReverseProxyClient({
      remoteAddress: "127.0.0.1",
      remotePort: controlPort,
      onError: (err) => {
        errorReceived = true;
        errorMessage = err;
      },
    });

    await client.start();
    await wait(50);

    client.openPort(localPort, proxyPort);
    await wait(100);

    expect(errorReceived).toBe(true);
    expect(errorMessage).toContain("authentication token is required");
  });

  test("rejects port opening with invalid auth token", async () => {
    const portRange = new PortRange();
    portRange.addRange(7100, 7200);

    const checkAuth: CheckAuthentication = async (token: string, port: number) => {
      return token === "valid-udp-token";
    };

    server = new UDPReverseProxyServer({
      controlPort,
      allowedPorts: portRange,
      checkAuthentication: checkAuth,
    });

    let errorReceived = false;
    let errorMessage = "";

    client = new UDPReverseProxyClient({
      remoteAddress: "127.0.0.1",
      remotePort: controlPort,
      onError: (err) => {
        errorReceived = true;
        errorMessage = err;
      },
    });

    await client.start();
    await wait(50);

    client.openPort(localPort, proxyPort, "wrong-token");
    await wait(100);

    expect(errorReceived).toBe(true);
    expect(errorMessage).toContain("Authentication failed");
  });

  test("opens port with valid auth token", async () => {
    const portRange = new PortRange();
    portRange.addRange(7100, 7200);

    const checkAuth: CheckAuthentication = async (token: string, port: number) => {
      return token === "valid-udp-token";
    };

    server = new UDPReverseProxyServer({
      controlPort,
      allowedPorts: portRange,
      checkAuthentication: checkAuth,
    });

    let errorReceived = false;

    client = new UDPReverseProxyClient({
      remoteAddress: "127.0.0.1",
      remotePort: controlPort,
      onError: () => {
        errorReceived = true;
      },
    });

    await client.start();
    await wait(50);

    client.openPort(localPort, proxyPort, "valid-udp-token");
    await wait(100);

    expect(errorReceived).toBe(false);

    // Verify connection works
    const testSocket = await Bun.udpSocket({
      hostname: "0.0.0.0",
      port: 0,
      socket: {
        data() {},
      },
    });

    const testData = new Uint8Array([1, 2, 3, 4, 5]);
    testSocket.send(testData, proxyPort, "127.0.0.1");

    await wait(100);
    testSocket.close();
  });

  test("async auth validation works correctly", async () => {
    const portRange = new PortRange();
    portRange.addRange(7100, 7200);

    // Simulate async auth check (e.g., database lookup)
    const checkAuth: CheckAuthentication = async (token: string, port: number) => {
      await wait(50); // Simulate async operation
      return token === "async-validated-token";
    };

    server = new UDPReverseProxyServer({
      controlPort,
      allowedPorts: portRange,
      checkAuthentication: checkAuth,
    });

    let errorReceived = false;

    client = new UDPReverseProxyClient({
      remoteAddress: "127.0.0.1",
      remotePort: controlPort,
      onError: () => {
        errorReceived = true;
      },
    });

    await client.start();
    await wait(50);

    client.openPort(localPort, proxyPort, "async-validated-token");
    await wait(200); // Wait for async auth

    expect(errorReceived).toBe(false);
  });
});
