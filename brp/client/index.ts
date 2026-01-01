import { type Socket } from "bun";
import { MessageType, encodeMessage, MessageDecoder, type Message } from "../protocol";

interface ClientOptions {
  localPort: number;
  remoteAddress: string;
  remotePort: number;
}

export class ReverseProxyClient {
  private localPort: number;
  private remoteAddress: string;
  private remotePort: number;
  private localConnections = new Map<number, Socket>();
  private pendingData = new Map<number, Uint8Array[]>();
  private decoder = new MessageDecoder();
  private controlSocket: Socket | null = null;

  constructor(options: ClientOptions) {
    this.localPort = options.localPort;
    this.remoteAddress = options.remoteAddress;
    this.remotePort = options.remotePort;
  }

  async start() {
    try {
      this.controlSocket = await Bun.connect({
        hostname: this.remoteAddress,
        port: this.remotePort,
        socket: {
          open: (socket) => this.handleControlOpen(socket),
          data: (socket, data) => this.handleControlData(socket, data),
          close: (socket) => this.handleControlClose(socket),
          error: (socket, error) => this.handleControlError(socket, error),
          connectError: (socket, error) => this.handleControlConnectError(socket, error),
          end: (socket) => this.handleControlEnd(socket),
          timeout: (socket) => this.handleControlTimeout(socket),
        },
      });

      console.log(`Client started`);
      console.log(`  Local port: ${this.localPort}`);
      console.log(`  Remote: ${this.remoteAddress}:${this.remotePort}`);
    } catch (error) {
      console.error("Failed to start client:", error);
      process.exit(1);
    }
  }

  stop() {
    this.controlSocket?.end();
    this.controlSocket = null;
  }

  private sendToServer(msg: Message) {
    if (this.controlSocket) {
      const encoded = encodeMessage(msg);
      this.controlSocket.write(encoded);
    }
  }

  private handleControlOpen(socket: Socket) {
    console.log(`Connected to server at ${this.remoteAddress}:${this.remotePort}`);
  }

  private handleControlData(socket: Socket, data: Buffer) {
    console.log(`[Client] Received ${data.byteLength} bytes from server`);
    const messages = this.decoder.decode(new Uint8Array(data));
    console.log(`[Client] Decoded ${messages.length} messages`);

    for (const msg of messages) {
      if (msg.type === MessageType.NEW_CONNECTION) {
        this.handleNewConnection(msg.connectionId);
      } else if (msg.type === MessageType.DATA) {
        this.handleDataMessage(msg);
      } else if (msg.type === MessageType.CLOSE) {
        this.handleCloseMessage(msg.connectionId);
      }
    }
  }

  private handleControlClose(socket: Socket) {
    console.log("Disconnected from server");
    this.controlSocket = null;
    this.decoder.reset();

    // Close all local connections
    for (const [id, localSocket] of this.localConnections) {
      localSocket.end();
    }
    this.localConnections.clear();
  }

  private handleControlError(socket: Socket, error: Error) {
    console.error("Control socket error:", error);
  }

  private handleControlConnectError(socket: Socket, error: Error) {
    console.error(`Failed to connect to server at ${this.remoteAddress}:${this.remotePort}:`, error);
    process.exit(1);
  }

  private handleControlEnd(socket: Socket) {
    console.log("Server closed the connection");
  }

  private handleControlTimeout(socket: Socket) {
    console.error("Connection to server timed out");
  }

  private handleNewConnection(connectionId: number) {
    console.log(`New connection request: ${connectionId}`);

    // Initialize pending data buffer for this connection
    this.pendingData.set(connectionId, []);

    Bun.connect({
      hostname: "localhost",
      port: this.localPort,
      socket: {
        open: (localSocket) => this.handleLocalOpen(localSocket, connectionId),
        data: (localSocket, localData) => this.handleLocalData(localSocket, localData),
        close: (localSocket) => this.handleLocalClose(localSocket),
        error: (localSocket, error) => this.handleLocalError(localSocket, error),
        connectError: (localSocket, error) => this.handleLocalConnectError(localSocket, error, connectionId),
      },
    });
  }

  private handleDataMessage(msg: Message) {
    console.log(`[Client] Got DATA message for connection ${msg.connectionId}, ${msg.data?.length} bytes`);
    const localSocket = this.localConnections.get(msg.connectionId);
    if (localSocket && msg.data) {
      console.log(`[Client] Forwarding to local socket`);
      localSocket.write(msg.data);
    } else if (msg.data) {
      // Connection not ready yet, buffer the data
      console.log(`[Client] Buffering data for connection ${msg.connectionId}`);
      const pending = this.pendingData.get(msg.connectionId);
      if (pending) {
        pending.push(msg.data);
      }
    }
  }

  private handleCloseMessage(connectionId: number) {
    const localSocket = this.localConnections.get(connectionId);
    if (localSocket) {
      localSocket.end();
      this.localConnections.delete(connectionId);
    }
  }

  private handleLocalOpen(localSocket: Socket, connectionId: number) {
    this.localConnections.set(connectionId, localSocket);
    (localSocket as any).connectionId = connectionId;
    console.log(`Connected to local service for connection ${connectionId}`);

    // Flush any pending data
    const pending = this.pendingData.get(connectionId);
    if (pending && pending.length > 0) {
      console.log(`[Client] Flushing ${pending.length} pending messages for connection ${connectionId}`);
      for (const data of pending) {
        localSocket.write(data);
      }
    }
    this.pendingData.delete(connectionId);
  }

  private handleLocalData(localSocket: Socket, localData: Buffer) {
    const connectionId = (localSocket as any).connectionId;
    this.sendToServer({
      type: MessageType.DATA,
      connectionId,
      data: new Uint8Array(localData),
    });
  }

  private handleLocalClose(localSocket: Socket) {
    const connectionId = (localSocket as any).connectionId;
    console.log(`Local connection ${connectionId} closed`);

    this.localConnections.delete(connectionId);

    this.sendToServer({
      type: MessageType.CLOSE,
      connectionId,
    });
  }

  private handleLocalError(localSocket: Socket, error: Error) {
    const connectionId = (localSocket as any).connectionId;
    console.error(`Local connection ${connectionId} error:`, error);
  }

  private handleLocalConnectError(localSocket: Socket, error: Error, connectionId: number) {
    console.error(`Failed to connect to local service for connection ${connectionId}:`, error);

    this.sendToServer({
      type: MessageType.CLOSE,
      connectionId,
    });
  }
}

// Legacy function for backwards compatibility
export async function startClient(options: ClientOptions) {
  const client = new ReverseProxyClient(options);
  await client.start();
}
