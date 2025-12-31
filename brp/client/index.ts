import { type Socket } from "bun";
import { MessageType, encodeMessage, MessageDecoder, type Message } from "../protocol";

interface ClientOptions {
  localPort: number;
  remoteAddress: string;
  remotePort: number;
}

export async function startClient(options: ClientOptions) {
  const { localPort, remoteAddress, remotePort } = options;

  const localConnections = new Map<number, Socket>();
  const pendingData = new Map<number, Uint8Array[]>();
  const decoder = new MessageDecoder();
  let controlSocket: Socket | null = null;

  // Helper to send messages to server
  function sendToServer(msg: Message) {
    if (controlSocket) {
      const encoded = encodeMessage(msg);
      controlSocket.write(encoded);
    }
  }

  // Connect to server's control port
  try {
    controlSocket = await Bun.connect({
      hostname: remoteAddress,
      port: remotePort,
      socket: {
        open(socket) {
          console.log(`Connected to server at ${remoteAddress}:${remotePort}`);
        },

        data(socket, data) {
          // Decode messages from server
          console.log(`[Client] Received ${data.byteLength} bytes from server`);
          const messages = decoder.decode(new Uint8Array(data));
          console.log(`[Client] Decoded ${messages.length} messages`);

          for (const msg of messages) {
            if (msg.type === MessageType.NEW_CONNECTION) {
              // Server wants us to establish a new connection to local service
              console.log(`New connection request: ${msg.connectionId}`);

              // Initialize pending data buffer for this connection
              pendingData.set(msg.connectionId, []);

              Bun.connect({
                hostname: "localhost",
                port: localPort,
                socket: {
                  open(localSocket) {
                    localConnections.set(msg.connectionId, localSocket);
                    (localSocket as any).connectionId = msg.connectionId;
                    console.log(`Connected to local service for connection ${msg.connectionId}`);

                    // Flush any pending data
                    const pending = pendingData.get(msg.connectionId);
                    if (pending && pending.length > 0) {
                      console.log(`[Client] Flushing ${pending.length} pending messages for connection ${msg.connectionId}`);
                      for (const data of pending) {
                        localSocket.write(data);
                      }
                    }
                    pendingData.delete(msg.connectionId);
                  },

                  data(localSocket, localData) {
                    const connectionId = (localSocket as any).connectionId;
                    // Forward data from local service to server
                    sendToServer({
                      type: MessageType.DATA,
                      connectionId,
                      data: new Uint8Array(localData),
                    });
                  },

                  close(localSocket) {
                    const connectionId = (localSocket as any).connectionId;
                    console.log(`Local connection ${connectionId} closed`);

                    localConnections.delete(connectionId);

                    // Notify server about connection closure
                    sendToServer({
                      type: MessageType.CLOSE,
                      connectionId,
                    });
                  },

                  error(localSocket, error) {
                    const connectionId = (localSocket as any).connectionId;
                    console.error(`Local connection ${connectionId} error:`, error);
                  },

                  connectError(localSocket, error) {
                    console.error(`Failed to connect to local service for connection ${msg.connectionId}:`, error);

                    // Notify server that connection failed
                    sendToServer({
                      type: MessageType.CLOSE,
                      connectionId: msg.connectionId,
                    });
                  },
                },
              });
            } else if (msg.type === MessageType.DATA) {
              // Forward data from server to local connection
              console.log(`[Client] Got DATA message for connection ${msg.connectionId}, ${msg.data?.length} bytes`);
              const localSocket = localConnections.get(msg.connectionId);
              if (localSocket && msg.data) {
                console.log(`[Client] Forwarding to local socket`);
                localSocket.write(msg.data);
              } else if (msg.data) {
                // Connection not ready yet, buffer the data
                console.log(`[Client] Buffering data for connection ${msg.connectionId}`);
                const pending = pendingData.get(msg.connectionId);
                if (pending) {
                  pending.push(msg.data);
                }
              }
            } else if (msg.type === MessageType.CLOSE) {
              // Server wants us to close the local connection
              const localSocket = localConnections.get(msg.connectionId);
              if (localSocket) {
                localSocket.end();
                localConnections.delete(msg.connectionId);
              }
            }
          }
        },

        close(socket) {
          console.log("Disconnected from server");
          controlSocket = null;
          decoder.reset();

          // Close all local connections
          for (const [id, localSocket] of localConnections) {
            localSocket.end();
          }
          localConnections.clear();
        },

        error(socket, error) {
          console.error("Control socket error:", error);
        },

        connectError(socket, error) {
          console.error(`Failed to connect to server at ${remoteAddress}:${remotePort}:`, error);
          process.exit(1);
        },

        end(socket) {
          console.log("Server closed the connection");
        },

        timeout(socket) {
          console.error("Connection to server timed out");
        },
      },
    });

    console.log(`Client started`);
    console.log(`  Local port: ${localPort}`);
    console.log(`  Remote: ${remoteAddress}:${remotePort}`);
  } catch (error) {
    console.error("Failed to start client:", error);
    process.exit(1);
  }
}
