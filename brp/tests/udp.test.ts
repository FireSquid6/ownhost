import { test, expect } from "bun:test";
import { UDPReverseProxyServer } from "../server/udp";
import { UDPReverseProxyClient } from "../client/udp";

test("UDP reverse proxy forwards data correctly", async () => {
  const LOCAL_PORT = 9101;
  const PROXY_PORT = 9102;
  const CONTROL_PORT = 9103;

  // Step 1: Start a simple UDP echo server (this is what we're exposing)
  const echoServer = await Bun.udpSocket({
    port: LOCAL_PORT,
    socket: {
      data(socket, buf, port, address) {
        // Echo back the data
        console.log(`[Echo] Received from ${address}:${port}:`, new TextDecoder().decode(buf));
        socket.send(buf, port, address);
      },
    },
  });

  // Step 2: Start the reverse proxy server
  const server = new UDPReverseProxyServer({
    proxyPort: PROXY_PORT,
    controlPort: CONTROL_PORT,
  });
  await server.start();

  // Give server time to start
  await Bun.sleep(100);

  // Step 3: Start the client
  const client = new UDPReverseProxyClient({
    localPort: LOCAL_PORT,
    remoteAddress: "localhost",
    remotePort: CONTROL_PORT,
  });
  await client.start();

  // Give client time to connect
  await Bun.sleep(100);

  // Step 4: Send data through the proxy and test
  const testData = "Hello, UDP World!";
  let receivedData = "";

  const testPromise = new Promise<void>((resolve, reject) => {
    Bun.udpSocket({
      socket: {
        data(socket, buf, port, address) {
          receivedData = new TextDecoder().decode(buf);
          console.log(`[Test] Received:`, receivedData);
          if (receivedData === testData) {
            socket.close();
            resolve();
          }
        },
      },
    }).then((testSocket) => {
      console.log(`[Test] Sending to proxy: ${testData}`);
      testSocket.send(testData, PROXY_PORT, "127.0.0.1");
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
  echoServer.close();
}, 10000);

test("UDP reverse proxy handles multiple packets", async () => {
  const LOCAL_PORT = 9104;
  const PROXY_PORT = 9105;
  const CONTROL_PORT = 9106;

  // Start echo server
  const echoServer = await Bun.udpSocket({
    port: LOCAL_PORT,
    socket: {
      data(socket, buf, port, address) {
        socket.send(buf, port, address);
      },
    },
  });

  // Start reverse proxy server
  const server = new UDPReverseProxyServer({
    proxyPort: PROXY_PORT,
    controlPort: CONTROL_PORT,
  });
  await server.start();

  await Bun.sleep(100);

  // Start client
  const client = new UDPReverseProxyClient({
    localPort: LOCAL_PORT,
    remoteAddress: "localhost",
    remotePort: CONTROL_PORT,
  });
  await client.start();

  await Bun.sleep(100);

  // Send multiple packets
  const numPackets = 5;
  const receivedPackets: string[] = [];

  const testPromise = new Promise<void>((resolve, reject) => {
    Bun.udpSocket({
      socket: {
        data(socket, buf, port, address) {
          const text = new TextDecoder().decode(buf);
          receivedPackets.push(text);
          console.log(`[Test] Received packet ${receivedPackets.length}: ${text}`);

          if (receivedPackets.length === numPackets) {
            socket.close();
            resolve();
          }
        },
      },
    }).then((testSocket) => {
      // Send multiple packets
      for (let i = 0; i < numPackets; i++) {
        const message = `Message ${i}`;
        console.log(`[Test] Sending: ${message}`);
        testSocket.send(message, PROXY_PORT, "127.0.0.1");
      }
    });
  });

  // Wait for test to complete
  await Promise.race([
    testPromise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error("Test timeout")), 5000)
    ),
  ]);

  // Verify all packets were received
  expect(receivedPackets.length).toBe(numPackets);
  for (let i = 0; i < numPackets; i++) {
    expect(receivedPackets).toContain(`Message ${i}`);
  }

  // Cleanup
  server.stop();
  echoServer.close();
}, 10000);
