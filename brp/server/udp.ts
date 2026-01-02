import { type Socket, type TCPSocketListener } from "bun";
import { MessageType, encodeMessage, MessageDecoder, type Message } from "../protocol";

interface ServerOptions {
  proxyPort: number;
  controlPort: number;
}

interface RemoteAddress {
  port: number;
  address: string;
}

export class UDPReverseProxyServer {
  private proxyPort: number;
  private controlPort: number;
  private nextConnectionId = 1;
  private proxyConnections = new Map<number, RemoteAddress>();
  private addressToConnectionId = new Map<string, number>();
  private controlSocket: Socket | null = null;
  private decoder = new MessageDecoder();
  private controlServer: TCPSocketListener<undefined> | null = null;
  private proxyServer: Awaited<ReturnType<typeof Bun.udpSocket>> | null = null;

  constructor(options: ServerOptions) {
    this.proxyPort = options.proxyPort;
    this.controlPort = options.controlPort;
  }

  async start() {
    // Control port - TCP connection from the client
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

    // Proxy port - UDP socket for end users
    this.proxyServer = await Bun.udpSocket({
      port: this.proxyPort,
      socket: {
        data: (socket, buf, port, address) => {
          if (typeof port === 'number' && typeof address === 'string') {
            this.handleProxyData(socket, buf, port, address);
          }
        },
      },
    });

    console.log(`UDP Server started`);
    console.log(`  Proxy port: ${this.proxyPort} (UDP)`);
    console.log(`  Control port: ${this.controlPort} (TCP)`);
  }

  stop() {
    this.controlServer?.stop();
    this.proxyServer?.close();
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
        // Forward data to the appropriate proxy connection (UDP peer)
        const remoteAddr = this.proxyConnections.get(msg.connectionId);
        if (remoteAddr && msg.data && this.proxyServer) {
          console.log(`[Server] Sending ${msg.data.length} bytes to ${remoteAddr.address}:${remoteAddr.port}`);
          this.proxyServer.send(msg.data, remoteAddr.port, remoteAddr.address);
        }
      } else if (msg.type === MessageType.CLOSE) {
        // Remove the UDP "connection"
        const remoteAddr = this.proxyConnections.get(msg.connectionId);
        if (remoteAddr) {
          const key = `${remoteAddr.address}:${remoteAddr.port}`;
          this.addressToConnectionId.delete(key);
          this.proxyConnections.delete(msg.connectionId);
          console.log(`UDP connection ${msg.connectionId} closed`);
        }
      }
    }
  }

  private handleControlClose(socket: Socket) {
    console.log("Control connection closed");
    this.controlSocket = null;
    this.decoder.reset();

    // Clear all UDP "connections"
    this.proxyConnections.clear();
    this.addressToConnectionId.clear();
  }

  private handleControlError(socket: Socket, error: Error) {
    console.error("Control socket error:", error);
  }

  private handleProxyData(socket: Awaited<ReturnType<typeof Bun.udpSocket>>, buf: Buffer, port: number, address: string) {
    const key = `${address}:${port}`;
    let connectionId = this.addressToConnectionId.get(key);

    // If this is a new UDP peer, create a new "connection"
    if (!connectionId) {
      connectionId = this.nextConnectionId++;
      this.proxyConnections.set(connectionId, { port, address });
      this.addressToConnectionId.set(key, connectionId);

      console.log(`New UDP connection ${connectionId} from ${address}:${port}`);

      // Notify client about new connection
      if (this.controlSocket) {
        const msg = encodeMessage({
          type: MessageType.NEW_CONNECTION,
          connectionId,
        });
        this.controlSocket.write(msg);
      } else {
        // No client connected, remove the connection
        console.log(`No client connected, dropping UDP packet from ${address}:${port}`);
        this.proxyConnections.delete(connectionId);
        this.addressToConnectionId.delete(key);
        return;
      }
    }

    console.log(`[Server] UDP ${connectionId} received ${buf.byteLength} bytes from ${address}:${port}`);

    // Forward data to client over TCP control channel
    if (this.controlSocket) {
      const msg = encodeMessage({
        type: MessageType.DATA,
        connectionId,
        data: new Uint8Array(buf),
      });
      console.log(`[Server] Forwarding ${msg.length} bytes to client`);
      this.controlSocket.write(msg);
    }
  }
}
