import { test, expect } from "bun:test";
import { TCPReverseProxyServer } from "../server/old-tcp";
import { TCPReverseProxyClient } from "../client/old-tcp";

test("reverse proxy forwards data correctly", async () => {
  const LOCAL_PORT = 9001;
  const PROXY_PORT = 9002;
  const CONTROL_PORT = 9003;

  // Step 1: Start a simple echo server (this is what we're exposing)
  const echoServer = Bun.listen({
    hostname: "localhost",
    port: LOCAL_PORT,
    socket: {
      data(socket, data) {
        // Echo back the data
        socket.write(data);
      },
      open() {},
      close() {},
      error(socket, error) {
        console.error("Echo server error:", error);
      },
    },
  });

  // Step 2: Start the reverse proxy server
  const server = new TCPReverseProxyServer({
    proxyPort: PROXY_PORT,
    controlPort: CONTROL_PORT,
  });
  server.start();

  // Give server time to start
  await Bun.sleep(100);

  // Step 3: Start the client
  const client = new TCPReverseProxyClient({
    localPort: LOCAL_PORT,
    remoteAddress: "localhost",
    remotePort: CONTROL_PORT,
  });
  await client.start();

  // Give client time to connect
  await Bun.sleep(100);

  // Step 4: Connect to the proxy port and test data forwarding
  const testData = "Hello, World!";
  let receivedData = "";

  const testPromise = new Promise<void>((resolve, reject) => {
    Bun.connect({
      hostname: "localhost",
      port: PROXY_PORT,
      socket: {
        open(socket) {
          // Send test data
          socket.write(testData);
        },
        data(socket, data) {
          receivedData += new TextDecoder().decode(data);
          if (receivedData === testData) {
            socket.end();
            resolve();
          }
        },
        close() {},
        error(socket, error) {
          reject(error);
        },
        connectError(socket, error) {
          reject(error);
        },
      },
    });
  });

  // Wait for test to complete (with timeout)
  await Promise.race([
    testPromise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error("Test timeout")), 5000)
    ),
  ]);

  // Verify the data was correctly forwarded
  expect(receivedData).toBe(testData);

  // Cleanup
  server.stop();
  echoServer.stop();
}, 10000);

test("reverse proxy handles multiple connections", async () => {
  const LOCAL_PORT = 9004;
  const PROXY_PORT = 9005;
  const CONTROL_PORT = 9006;

  // Start echo server
  const echoServer = Bun.listen({
    hostname: "localhost",
    port: LOCAL_PORT,
    socket: {
      data(socket, data) {
        socket.write(data);
      },
      open() {},
      close() {},
      error(socket, error) {
        console.error("Echo server error:", error);
      },
    },
  });

  // Start reverse proxy server
  const server = new TCPReverseProxyServer({
    proxyPort: PROXY_PORT,
    controlPort: CONTROL_PORT,
  });
  server.start();

  await Bun.sleep(100);

  // Start client
  const client = new TCPReverseProxyClient({
    localPort: LOCAL_PORT,
    remoteAddress: "localhost",
    remotePort: CONTROL_PORT,
  });
  await client.start();

  await Bun.sleep(100);

  // Create multiple connections
  const numConnections = 5;
  const promises: Promise<void>[] = [];

  for (let i = 0; i < numConnections; i++) {
    const testData = `Message ${i}`;
    const promise = new Promise<void>((resolve, reject) => {
      let receivedData = "";

      Bun.connect({
        hostname: "localhost",
        port: PROXY_PORT,
        socket: {
          open(socket) {
            socket.write(testData);
          },
          data(socket, data) {
            receivedData += new TextDecoder().decode(data);
            if (receivedData === testData) {
              socket.end();
              resolve();
            }
          },
          close() {},
          error(socket, error) {
            reject(error);
          },
          connectError(socket, error) {
            reject(error);
          },
        },
      });
    });

    promises.push(promise);
  }

  // Wait for all connections to complete
  await Promise.race([
    Promise.all(promises),
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error("Test timeout")), 5000)
    ),
  ]);

  // Cleanup
  server.stop();
  echoServer.stop();
}, 10000);

test("reverse proxy works with HTTP server", async () => {
  const LOCAL_PORT = 9007;
  const PROXY_PORT = 9008;
  const CONTROL_PORT = 9009;

  // Step 1: Start a simple HTTP server
  const httpServer = Bun.serve({
    port: LOCAL_PORT,
    fetch(req) {
      const url = new URL(req.url);
      if (url.pathname === "/hello") {
        return new Response("Hello from HTTP server!", {
          headers: { "Content-Type": "text/plain" },
        });
      } else if (url.pathname === "/json") {
        return Response.json({ message: "JSON response", status: "ok" });
      } else if (req.method === "POST" && url.pathname === "/echo") {
        return new Response(req.body, {
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("Not Found", { status: 404 });
    },
  });

  // Step 2: Start the reverse proxy server
  const server = new TCPReverseProxyServer({
    proxyPort: PROXY_PORT,
    controlPort: CONTROL_PORT,
  });
  server.start();

  await Bun.sleep(100);

  // Step 3: Start the client
  const client = new TCPReverseProxyClient({
    localPort: LOCAL_PORT,
    remoteAddress: "localhost",
    remotePort: CONTROL_PORT,
  });
  await client.start();

  await Bun.sleep(100);

  // Step 4: Make HTTP requests through the proxy

  // Test 1: Simple GET request
  const response1 = await fetch(`http://localhost:${PROXY_PORT}/hello`);
  expect(response1.status).toBe(200);
  const text1 = await response1.text();
  expect(text1).toBe("Hello from HTTP server!");

  // Test 2: JSON response
  const response2 = await fetch(`http://localhost:${PROXY_PORT}/json`);
  expect(response2.status).toBe(200);
  const json2 = await response2.json() as { message: string; status: string };
  expect(json2.message).toBe("JSON response");
  expect(json2.status).toBe("ok");

  // Test 3: POST request with body
  const postData = { test: "data", number: 42 };
  const response3 = await fetch(`http://localhost:${PROXY_PORT}/echo`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(postData),
  });
  expect(response3.status).toBe(200);
  const json3 = await response3.json() as { test: string; number: number };
  expect(json3.test).toBe("data");
  expect(json3.number).toBe(42);

  // Test 4: 404 response
  const response4 = await fetch(`http://localhost:${PROXY_PORT}/notfound`);
  expect(response4.status).toBe(404);

  // Cleanup
  server.stop();
  httpServer.stop();
}, 10000);
