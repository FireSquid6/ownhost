import { type Socket } from "bun";
import { MessageType, encodeMessage, MessageDecoder, type Message } from "../protocol";

interface ServerOptions {
  proxyPort: number;
  controlPort: number;
}

export function startServer(options: ServerOptions) {
  const { proxyPort, controlPort } = options;

  let nextConnectionId = 1;
  const proxyConnections = new Map<number, Socket>();
  let controlSocket: Socket | null = null;
  const decoder = new MessageDecoder();

  // Control port - accepts connection from the client
  const controlServer = Bun.listen({
    hostname: "0.0.0.0",
    port: controlPort,
    socket: {
      open(socket) {
        if (controlSocket) {
          console.log("Control connection already exists, closing new connection");
          socket.end();
          return;
        }
        controlSocket = socket;
        console.log(`Client connected to control port ${controlPort}`);
      },

      data(socket, data) {
        // Decode messages from client
        const messages = decoder.decode(new Uint8Array(data));

        for (const msg of messages) {
          if (msg.type === MessageType.DATA) {
            // Forward data to the appropriate proxy connection
            const proxySocket = proxyConnections.get(msg.connectionId);
            if (proxySocket && msg.data) {
              proxySocket.write(msg.data);
            }
          } else if (msg.type === MessageType.CLOSE) {
            // Close the proxy connection
            const proxySocket = proxyConnections.get(msg.connectionId);
            if (proxySocket) {
              proxySocket.end();
              proxyConnections.delete(msg.connectionId);
            }
          }
        }
      },

      close(socket) {
        console.log("Control connection closed");
        controlSocket = null;
        decoder.reset();

        // Close all proxy connections
        for (const [id, proxySocket] of proxyConnections) {
          proxySocket.end();
        }
        proxyConnections.clear();
      },

      error(socket, error) {
        console.error("Control socket error:", error);
      },
    },
  });

  // Proxy port - accepts connections from end users
  const proxyServer = Bun.listen({
    hostname: "0.0.0.0",
    port: proxyPort,
    socket: {
      open(socket) {
        const connectionId = nextConnectionId++;
        proxyConnections.set(connectionId, socket);
        (socket as any).connectionId = connectionId;

        console.log(`New proxy connection ${connectionId}`);

        // Notify client about new connection
        if (controlSocket) {
          const msg = encodeMessage({
            type: MessageType.NEW_CONNECTION,
            connectionId,
          });
          controlSocket.write(msg);
        } else {
          // No client connected, close the proxy connection
          console.log(`No client connected, closing proxy connection ${connectionId}`);
          socket.end();
          proxyConnections.delete(connectionId);
        }
      },

      data(socket, data) {
        const connectionId = (socket as any).connectionId;
        console.log(`[Server] Proxy ${connectionId} received ${data.byteLength} bytes`);

        // Forward data to client
        if (controlSocket) {
          const msg = encodeMessage({
            type: MessageType.DATA,
            connectionId,
            data: new Uint8Array(data),
          });
          console.log(`[Server] Forwarding ${msg.data?.length} bytes to client`);
          controlSocket.write(msg);
        }
      },

      close(socket) {
        const connectionId = (socket as any).connectionId;
        console.log(`Proxy connection ${connectionId} closed`);

        proxyConnections.delete(connectionId);

        // Notify client about connection closure
        if (controlSocket) {
          const msg = encodeMessage({
            type: MessageType.CLOSE,
            connectionId,
          });
          controlSocket.write(msg);
        }
      },

      error(socket, error) {
        const connectionId = (socket as any).connectionId;
        console.error(`Proxy connection ${connectionId} error:`, error);
      },
    },
  });

  console.log(`Server started`);
  console.log(`  Proxy port: ${proxyPort}`);
  console.log(`  Control port: ${controlPort}`);

  return {
    controlServer,
    proxyServer,
    stop() {
      controlServer.stop();
      proxyServer.stop();
    },
  };
}
