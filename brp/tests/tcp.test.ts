import { test, expect } from "bun:test";
import { TCPReverseProxyClient } from "../client/tcp"
import { TCPReverseProxyServer } from "../server/tcp"
import { PortRange } from "../shared/portrange";
import { resolveSync } from "bun";


test("reverse proxy forwards data correctly with one port", async () => {
  const LOCAL_PORT = 9001;
  const PROXY_PORT = 9002;
  const CONTROL_PORT = 9003;


  // simple process for testing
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

  const range = new PortRange();
  range.addRange(PROXY_PORT, PROXY_PORT);

  const server = new TCPReverseProxyServer({
    allowedPorts: range,
    controlPort: CONTROL_PORT,
  });

  // give it time to startup
  await Bun.sleep(100);

  const client = new TCPReverseProxyClient({
    remoteAddress: "localhost",
    remotePort: CONTROL_PORT,
  })
  await client.start();
  client.openPort(LOCAL_PORT, PROXY_PORT);

  // give it time to connect
  await Bun.sleep(100);

  const testData = "Hello, world!";
  let recievedData = "";

  const testPromise = new Promise<void>((resolve, reject) => {
    Bun.connect({
      hostname: "localhost",
      port: PROXY_PORT,
      socket: {
        open(socket) {
          console.log("proxy connected!");
          socket.write(testData);
        },
        data(socket, data) {
          recievedData += new TextDecoder().decode(data);
          if (recievedData === testData) {
            socket.end();
            resolve();
          }
        },
        close() {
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

  await Promise.race([
    testPromise,
    new Promise((_, reject) => setTimeout(() => reject(new Error("test timeout")), 5000))
  ]);

  expect(recievedData).toBe(testData);

  server.stop();
  echoServer.stop();
});
