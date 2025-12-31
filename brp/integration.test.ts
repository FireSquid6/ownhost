import { test, expect, describe, beforeAll, afterAll, afterEach } from "bun:test";
import { ReverseProxyServer } from "./server/index";
import { ReverseProxyClient } from "./client/index";

test("Integration Tests", async () => {
  const CONTROL_PORT = 9000;
  const PROXY_PORT = 9001;
  const LOCAL_HTTP_PORT = 9002;

  const testHttpServer = Bun.serve({
    port: LOCAL_HTTP_PORT,
    fetch(req) {
      return new Response("Hello from local server!");
    },
  });

  // Start the reverse proxy server
  const server = new ReverseProxyServer(CONTROL_PORT, [PROXY_PORT]);
  await server.start();

  // Give the server a moment to start
  await new Promise((resolve) => setTimeout(resolve, 100));

  // Start the client once for all tests
  const client = new ReverseProxyClient(
    "localhost",
    CONTROL_PORT,
    [{ remotePort: PROXY_PORT, localPort: LOCAL_HTTP_PORT }],
    { autoReconnect: false }
  );

  await client.start();

  // Give the client time to connect and register
  await new Promise((resolve) => setTimeout(resolve, 200));

  const response = await fetch(`http://localhost:${PROXY_PORT}/`);
  console.log("Got response");
  const text = await response.text();

  expect(response.status).toBe(200);
  expect(text).toBe("Hello from local server!");

  console.log("EVERTHING WAS OK!!")

  // const requests = [];
  // for (let i = 0; i < 10; i++) {
  //   requests.push(fetch(`http://localhost:${PROXY_PORT}/`));
  // }
  //
  // const responses = await Promise.all(requests);
  //
  // for (const response of responses) {
  //   expect(response.status).toBe(200);
  //   const text = await response.text();
  //   expect(text).toBe("Hello from local server!");
  // }

  client.stop();
  testHttpServer.stop();
  server.stop();
});
