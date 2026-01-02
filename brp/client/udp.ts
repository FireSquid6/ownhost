import { type Socket } from "bun";
import { MessageType, encodeMessage, MessageDecoder, type Message } from "../protocol";

interface ClientOptions {
  localPort: number;
  remoteAddress: string;
  remotePort: number;
}

interface LocalUDPConnection {
  socket: Awaited<ReturnType<typeof Bun.udpSocket>>;
  remotePort: number;
  remoteAddress: string;
}

export class UDPReverseProxyClient {
  private localPort: number;
  private remoteAddress: string;
  private remotePort: number;
  private localConnections = new Map<number, LocalUDPConnection>();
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

      console.log(`UDP Client started`);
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

    // Close all local UDP connections
    for (const [id, conn] of this.localConnections) {
      conn.socket.close();
    }
    this.localConnections.clear();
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
    for (const [id, conn] of this.localConnections) {
      conn.socket.close();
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

  private async handleNewConnection(connectionId: number) {
    console.log(`New connection request: ${connectionId}`);

    // Initialize pending data buffer for this connection
    this.pendingData.set(connectionId, []);

    try {
      // Create a connected UDP socket to the local service
      const localSocket = await Bun.udpSocket({
        connect: {
          hostname: "localhost",
          port: this.localPort,
        },
        socket: {
          data: (socket, buf, port, address) => {
            if (typeof port === 'number' && typeof address === 'string') {
              this.handleLocalData(socket, buf, port, address, connectionId);
            }
          },
        },
      });

      this.localConnections.set(connectionId, {
        socket: localSocket,
        remotePort: this.localPort,
        remoteAddress: "localhost",
      });

      console.log(`Connected to local UDP service for connection ${connectionId}`);

      // Flush any pending data
      const pending = this.pendingData.get(connectionId);
      if (pending && pending.length > 0) {
        console.log(`[Client] Flushing ${pending.length} pending messages for connection ${connectionId}`);
        for (const data of pending) {
          localSocket.send(data);
        }
      }
      this.pendingData.delete(connectionId);
    } catch (error) {
      console.error(`Failed to create local UDP socket for connection ${connectionId}:`, error);

      // Notify server that connection failed
      this.sendToServer({
        type: MessageType.CLOSE,
        connectionId,
      });
    }
  }

  private handleDataMessage(msg: Message) {
    console.log(`[Client] Got DATA message for connection ${msg.connectionId}, ${msg.data?.length} bytes`);
    const localConn = this.localConnections.get(msg.connectionId);
    if (localConn && msg.data) {
      console.log(`[Client] Forwarding to local UDP socket`);
      localConn.socket.send(msg.data);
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
    const localConn = this.localConnections.get(connectionId);
    if (localConn) {
      localConn.socket.close();
      this.localConnections.delete(connectionId);
    }
  }

  private handleLocalData(socket: Awaited<ReturnType<typeof Bun.udpSocket>>, buf: Buffer, port: number, address: string, connectionId: number) {
    console.log(`[Client] Local UDP received ${buf.byteLength} bytes for connection ${connectionId}`);

    this.sendToServer({
      type: MessageType.DATA,
      connectionId,
      data: new Uint8Array(buf),
    });
  }
}
