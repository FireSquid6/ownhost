import { test, expect, describe, beforeAll, afterAll, afterEach } from "bun:test";
import { ReverseProxyServer } from "./server/index";
import { ReverseProxyClient } from "./client/index";

describe("Integration Tests", () => {
  let server: ReverseProxyServer;
  let client: ReverseProxyClient | null = null;
  let testHttpServer: any;

  const CONTROL_PORT = 9000;
  const PROXY_PORT = 9001;
  const LOCAL_HTTP_PORT = 9002;

  beforeAll(async () => {
    // Start a simple HTTP server to proxy to
    testHttpServer = Bun.serve({
      port: LOCAL_HTTP_PORT,
      fetch(req) {
        return new Response("Hello from local server!");
      },
    });

    // Start the reverse proxy server
    server = new ReverseProxyServer(CONTROL_PORT, [PROXY_PORT]);
    await server.start();

    // Give the server a moment to start
    await new Promise((resolve) => setTimeout(resolve, 100));
  });

  afterEach(() => {
    if (client) {
      client.stop();
      client = null;
    }
  });

  afterAll(() => {
    if (testHttpServer) {
      testHttpServer.stop();
    }
  });

  test("client connects and allocates port", async () => {
    return new Promise(async (resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error("Test timeout"));
      }, 5000);

      client = new ReverseProxyClient(
        "localhost",
        CONTROL_PORT,
        [{ remotePort: PROXY_PORT, localPort: LOCAL_HTTP_PORT }],
        { autoReconnect: false }
      );

      await client.start();

      // Give the client time to connect and register
      await new Promise((r) => setTimeout(r, 200));

      clearTimeout(timeout);
      resolve(true);
    });
  });

  test("proxies HTTP traffic correctly", async () => {
    // Make a request through the proxy
    const response = await fetch(`http://localhost:${PROXY_PORT}/`);
    const text = await response.text();

    expect(response.status).toBe(200);
    expect(text).toBe("Hello from local server!");
  });

  test("handles multiple concurrent connections", async () => {
    const requests = [];
    for (let i = 0; i < 10; i++) {
      requests.push(fetch(`http://localhost:${PROXY_PORT}/`));
    }

    const responses = await Promise.all(requests);

    for (const response of responses) {
      expect(response.status).toBe(200);
      const text = await response.text();
      expect(text).toBe("Hello from local server!");
    }
  });

  test("handles binary data correctly", async () => {
    // Stop the HTTP server and start a TCP echo server
    testHttpServer.stop();

    return new Promise(async (resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error("Test timeout"));
      }, 5000);

      // Create a TCP echo server
      const echoServer = Bun.listen({
        hostname: "localhost",
        port: LOCAL_HTTP_PORT,
        socket: {
          data(socket, data) {
            socket.write(data);
          },
          open(socket) {},
          close(socket) {},
          error(socket, error) {},
        },
      });

      // Give it time to start
      await new Promise((r) => setTimeout(r, 100));

      try {
        // Connect to the proxied echo server
        const testData = new Uint8Array([1, 2, 3, 4, 5, 255, 0, 128]);
        let receivedData = new Uint8Array(0);

        const clientSocket = await Bun.connect({
          hostname: "localhost",
          port: PROXY_PORT,
          socket: {
            data(socket, data) {
              const combined = new Uint8Array(receivedData.length + data.length);
              combined.set(receivedData);
              combined.set(data, receivedData.length);
              receivedData = combined;

              if (receivedData.length >= testData.length) {
                socket.end();
              }
            },
            open(socket) {
              socket.write(testData);
            },
            close(socket) {
              echoServer.stop();
              clearTimeout(timeout);

              // Restart the HTTP server for other tests
              testHttpServer = Bun.serve({
                port: LOCAL_HTTP_PORT,
                fetch(req) {
                  return new Response("Hello from local server!");
                },
              });

              // Verify the echoed data matches
              expect(receivedData.slice(0, testData.length)).toEqual(testData);
              resolve(true);
            },
            error(socket, error) {
              echoServer.stop();
              clearTimeout(timeout);

              // Restart the HTTP server even on error
              testHttpServer = Bun.serve({
                port: LOCAL_HTTP_PORT,
                fetch(req) {
                  return new Response("Hello from local server!");
                },
              });

              reject(error);
            },
          },
        });
      } catch (error) {
        echoServer.stop();
        clearTimeout(timeout);

        // Restart the HTTP server even on error
        testHttpServer = Bun.serve({
          port: LOCAL_HTTP_PORT,
          fetch(req) {
            return new Response("Hello from local server!");
          },
        });

        reject(error);
      }
    });
  });
});
