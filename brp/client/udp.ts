import { encodeMessage, MessageDecoder, type Message } from "../protocol";
import { Logger } from "../shared/logger";
import { ClientHandler } from "./handler";

export interface ClientOptions {
  remotePort: number;
  remoteAddress: string;
  onError?: (err: string) => void;
}

interface LocalConnectionInfo {
  localPort: number;
  socket: any; // Bun UDP socket
  lastActivity: number;
}

export class UDPReverseProxyClient {
  private remoteAddress: string;
  private remotePort: number;

  private messageDecoder: MessageDecoder = new MessageDecoder();
  private controlSocket: any = null; // Bun UDP socket
  private logger = new Logger("[UDP-CLIENT] ");
  private bufferedMessages: Message[] = [];

  // connectionId -> LocalConnectionInfo
  private localConnections: Map<number, LocalConnectionInfo> = new Map();

  private handler: ClientHandler;

  // Track local socket addresses: "localPort:remoteAddr:remotePort" -> connectionId
  private addressToConnectionId: Map<string, number> = new Map();

  private cleanupInterval: Timer | null = null;
  private readonly IDLE_TIMEOUT = 60000; // 60 seconds

  constructor(options: ClientOptions) {
    this.remotePort = options.remotePort;
    this.remoteAddress = options.remoteAddress;

    this.handler = new ClientHandler(
      {
        sendData: this.sendData,
        createConnection: this.createConnection,
        removeConnection: this.removeConnection,
      },
      {
        sendMessage: this.sendMessage,
      },
      options.onError
    );
  }

  private sendData = (connectionId: number, localPort: number, data: Uint8Array): void => {
    const connection = this.localConnections.get(connectionId);

    if (!connection) {
      this.logger.error(`Tried to send data to connection ${connectionId} on port ${localPort} which does not exist`);
      return;
    }

    // For UDP, we send to localhost on the local port
    // The data came from a specific remote address, but we're echoing to the local service
    connection.socket.send(data, localPort, "127.0.0.1");
    connection.lastActivity = Date.now();
  }

  private createConnection = async (connectionId: number, localPort: number): Promise<void> => {
    try {
      // Create a UDP socket for this connection
      const socket = await Bun.udpSocket({
        port: 0, // Let the OS assign a port
        hostname: "0.0.0.0",
        socket: {
          data: (socket, data, port, address) => {
            this.onLocalData(connectionId, localPort, data, address, port);
          },
        },
      });

      const connection: LocalConnectionInfo = {
        localPort,
        socket,
        lastActivity: Date.now(),
      };

      this.localConnections.set(connectionId, connection);
      this.logger.log(`Created UDP connection ${connectionId} for local port ${localPort}`);
    } catch (error) {
      this.logger.error(`Failed to create UDP connection to local service on port ${localPort}: ${error}`);
      this.handler.handleLocalClose(connectionId, localPort);
    }
  }

  private removeConnection = (connectionId: number): void => {
    const connection = this.localConnections.get(connectionId);

    if (!connection) {
      this.logger.error(`Tried to close connection ${connectionId} which doesn't exist`);
      return;
    }

    connection.socket.close();
    this.localConnections.delete(connectionId);

    // Clean up address mappings
    const keysToRemove: string[] = [];
    for (const [key, id] of this.addressToConnectionId.entries()) {
      if (id === connectionId) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      this.addressToConnectionId.delete(key);
    }
  }

  private sendMessage = (message: Message): void => {
    if (!this.controlSocket) {
      this.bufferedMessages.push(message);
    } else {
      const msg = encodeMessage(message);
      this.controlSocket.send(msg, this.remotePort, this.remoteAddress);
    }
  }

  async start() {
    try {
      this.controlSocket = await Bun.udpSocket({
        port: 0, // Let OS assign port
        hostname: "0.0.0.0",
        socket: {
          data: (socket, data, port, address) => {
            this.onControlData(data, address, port);
          },
        },
      });

      this.logger.log("UDP control socket created");

      // Send buffered messages
      for (const message of this.bufferedMessages) {
        this.sendMessage(message);
      }
      this.bufferedMessages = [];

      // Start cleanup interval
      this.cleanupInterval = setInterval(() => this.cleanupIdleConnections(), 10000);
    } catch (e) {
      this.logger.fatalError(`Failed to start UDP control client: ${e}`);
    }
  }

  stop() {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }

    if (this.controlSocket) {
      this.controlSocket.close();
      this.controlSocket = null;
    }

    for (const connection of this.localConnections.values()) {
      connection.socket.close();
    }

    this.localConnections.clear();
    this.addressToConnectionId.clear();
  }

  private onControlData = (data: Buffer, address: string, port: number) => {
    const messages = this.messageDecoder.decode(new Uint8Array(data));

    for (const message of messages) {
      this.handler.handleMessage(message);
    }
  }

  private onLocalData = (
    connectionId: number,
    localPort: number,
    data: Buffer,
    address: string,
    port: number
  ) => {
    const array = new Uint8Array(data);

    // Update last activity
    const connection = this.localConnections.get(connectionId);
    if (connection) {
      connection.lastActivity = Date.now();
    }

    this.handler.handleLocalData(connectionId, localPort, array);
  }

  openPort(local: number, remote: number, authToken?: string) {
    if (!this.controlSocket) {
      this.logger.fatalError("Tried to open a port before the connection was made");
    }
    this.handler.openPort(local, remote, authToken);
  }

  closePort(local: number) {
    if (!this.controlSocket) {
      this.logger.fatalError("Tried to close a port before the connection was made");
    }
    this.handler.closePort(local);
  }

  private cleanupIdleConnections() {
    const now = Date.now();
    const toRemove: number[] = [];

    for (const [connectionId, connection] of this.localConnections.entries()) {
      if (now - connection.lastActivity > this.IDLE_TIMEOUT) {
        toRemove.push(connectionId);
      }
    }

    for (const connectionId of toRemove) {
      const connection = this.localConnections.get(connectionId);
      if (connection) {
        this.handler.handleLocalClose(connectionId, connection.localPort);
        this.removeConnection(connectionId);
      }
    }
  }
}
