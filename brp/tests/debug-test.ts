import { TCPReverseProxyServer } from "../server/old-tcp";
import { TCPReverseProxyClient } from "../client/old-tcp";

const LOCAL_PORT = 9001;
const PROXY_PORT = 9002;
const CONTROL_PORT = 9003;

// Start echo server
console.log("Starting echo server...");
const echoServer = Bun.listen({
  hostname: "localhost",
  port: LOCAL_PORT,
  socket: {
    open(socket) {
      console.log("[Echo] Client connected");
    },
    data(socket, data) {
      const text = new TextDecoder().decode(data);
      console.log("[Echo] Received:", text);
      console.log("[Echo] Echoing back...");
      socket.write(data);
    },
    close() {
      console.log("[Echo] Client disconnected");
    },
    error(socket, error) {
      console.error("[Echo] Error:", error);
    },
  },
});

// Start reverse proxy server
console.log("Starting reverse proxy server...");
const server = new TCPReverseProxyServer({
  proxyPort: PROXY_PORT,
  controlPort: CONTROL_PORT,
});
server.start();

await Bun.sleep(100);

// Start client
console.log("Starting client...");
const client = new TCPReverseProxyClient({
  localPort: LOCAL_PORT,
  remoteAddress: "localhost",
  remotePort: CONTROL_PORT,
});
await client.start();

await Bun.sleep(100);

// Connect to proxy and test
console.log("Connecting to proxy...");
Bun.connect({
  hostname: "localhost",
  port: PROXY_PORT,
  socket: {
    open(socket) {
      console.log("[Test] Connected to proxy");
      const testData = "Hello, World!";
      console.log("[Test] Sending:", testData);
      socket.write(testData);
    },
    data(socket, data) {
      const text = new TextDecoder().decode(data);
      console.log("[Test] Received:", text);
      socket.end();
    },
    close() {
      console.log("[Test] Connection closed");
      process.exit(0);
    },
    error(socket, error) {
      console.error("[Test] Error:", error);
    },
    connectError(socket, error) {
      console.error("[Test] Connect error:", error);
    },
  },
});
