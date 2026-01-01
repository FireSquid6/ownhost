import { type Socket, type SocketHandler } from "bun";
import { MessageType, encodeMessage, MessageDecoder, type Message } from "../protocol";

interface ServerOptions {
  proxyPort: number;
  controlPort: number;
}

export class ReverseProxyServer {
  private proxyPort: number;
  private controlPort: number;
  private nextConnectionId = 1;
  private proxyConnections = new Map<number, Socket>();
  private controlSocket: Socket | null = null;
  private decoder = new MessageDecoder();
  private controlServer: ReturnType<typeof Bun.listen> | null = null;
  private proxyServer: ReturnType<typeof Bun.listen> | null = null;

  constructor(options: ServerOptions) {
    this.proxyPort = options.proxyPort;
    this.controlPort = options.controlPort;
  }

  start() {
    // Control port - accepts connection from the client
    this.controlServer = Bun.listen({
      hostname: "0.0.0.0",
      port: this.controlPort,
      socket: {
        open: (socket) => this.handleControlOpen(socket),
        data: (socket, data) => this.handleControlData(socket, data),
        close: (socket) => this.handleControlClose(socket),
        error: (socket, error) => this.handleControlError(socket, error),
      },
    });

    // Proxy port - accepts connections from end users
    this.proxyServer = Bun.listen({
      hostname: "0.0.0.0",
      port: this.proxyPort,
      socket: {
        open: (socket) => this.handleProxyOpen(socket),
        data: (socket, data) => this.handleProxyData(socket, data),
        close: (socket) => this.handleProxyClose(socket),
        error: (socket, error) => this.handleProxyError(socket, error),
      },
    });

    console.log(`Server started`);
    console.log(`  Proxy port: ${this.proxyPort}`);
    console.log(`  Control port: ${this.controlPort}`);
  }

  stop() {
    this.controlServer?.stop();
    this.proxyServer?.stop();
    this.controlServer = null;
    this.proxyServer = null;
  }

  private handleControlOpen(socket: Socket) {
    if (this.controlSocket) {
      console.log("Control connection already exists, closing new connection");
      socket.end();
      return;
    }
    this.controlSocket = socket;
    console.log(`Client connected to control port ${this.controlPort}`);
  }

  private handleControlData(socket: Socket, data: Buffer) {
    // Decode messages from client
    const messages = this.decoder.decode(new Uint8Array(data));

    for (const msg of messages) {
      if (msg.type === MessageType.DATA) {
        // Forward data to the appropriate proxy connection
        const proxySocket = this.proxyConnections.get(msg.connectionId);
        if (proxySocket && msg.data) {
          proxySocket.write(msg.data);
        }
      } else if (msg.type === MessageType.CLOSE) {
        // Close the proxy connection
        const proxySocket = this.proxyConnections.get(msg.connectionId);
        if (proxySocket) {
          proxySocket.end();
          this.proxyConnections.delete(msg.connectionId);
        }
      }
    }
  }

  private handleControlClose(socket: Socket) {
    console.log("Control connection closed");
    this.controlSocket = null;
    this.decoder.reset();

    // Close all proxy connections
    for (const [id, proxySocket] of this.proxyConnections) {
      proxySocket.end();
    }
    this.proxyConnections.clear();
  }

  private handleControlError(socket: Socket, error: Error) {
    console.error("Control socket error:", error);
  }

  private handleProxyOpen(socket: Socket) {
    const connectionId = this.nextConnectionId++;
    this.proxyConnections.set(connectionId, socket);
    (socket as any).connectionId = connectionId;

    console.log(`New proxy connection ${connectionId}`);

    // Notify client about new connection
    if (this.controlSocket) {
      const msg = encodeMessage({
        type: MessageType.NEW_CONNECTION,
        connectionId,
      });
      this.controlSocket.write(msg);
    } else {
      // No client connected, close the proxy connection
      console.log(`No client connected, closing proxy connection ${connectionId}`);
      socket.end();
      this.proxyConnections.delete(connectionId);
    }
  }

  private handleProxyData(socket: Socket, data: Buffer) {
    const connectionId = (socket as any).connectionId;
    console.log(`[Server] Proxy ${connectionId} received ${data.byteLength} bytes`);

    // Forward data to client
    if (this.controlSocket) {
      const msg = encodeMessage({
        type: MessageType.DATA,
        connectionId,
        data: new Uint8Array(data),
      });
      console.log(`[Server] Forwarding ${msg.length} bytes to client`);
      this.controlSocket.write(msg);
    }
  }

  private handleProxyClose(socket: Socket) {
    const connectionId = (socket as any).connectionId;
    console.log(`Proxy connection ${connectionId} closed`);

    this.proxyConnections.delete(connectionId);

    // Notify client about connection closure
    if (this.controlSocket) {
      const msg = encodeMessage({
        type: MessageType.CLOSE,
        connectionId,
      });
      this.controlSocket.write(msg);
    }
  }

  private handleProxyError(socket: Socket, error: Error) {
    const connectionId = (socket as any).connectionId;
    console.error(`Proxy connection ${connectionId} error:`, error);
  }
}

// Legacy function for backwards compatibility
export function startServer(options: ServerOptions) {
  const server = new ReverseProxyServer(options);
  server.start();
  return {
    stop: () => server.stop(),
  };
}
