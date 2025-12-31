import type { Socket } from "bun";
import type {
  Message,
  DataMessage,
  CloseMessage,
  NewConnectionMessage,
} from "../shared/protocol";
import {
  MessageType,
  encodeMessage,
  decodeMessage,
} from "../shared/protocol";
import { Logger } from "../shared/logger";

interface PortMapping {
  remotePort: number;
  localPort: number;
}

interface LocalConnection {
  socket: Socket;
  connectionId: string;
  port: number;
  buffer: Uint8Array;
}

export class ReverseProxyClient {
  private serverHost: string;
  private serverPort: number;
  private portMappings: PortMapping[];
  private serverSocket: Socket | null = null;
  private localConnections: Map<string, LocalConnection> = new Map();
  private buffer: Uint8Array = new Uint8Array(0);
  private reconnectInterval: number = 5000;
  private reconnectTimer: Timer | null = null;
  private autoReconnect: boolean = true;
  private logger: Logger;

  constructor(serverHost: string, serverPort: number, portMappings: PortMapping[], options?: { autoReconnect?: boolean; reconnectInterval?: number }) {
    this.serverHost = serverHost;
    this.serverPort = serverPort;
    this.portMappings = portMappings;
    this.autoReconnect = options?.autoReconnect ?? true;
    this.reconnectInterval = options?.reconnectInterval ?? 5000;
    this.logger = new Logger("[CLIENT] ");
  }

  async start() {
    this.logger.log(`Connecting to server at ${this.serverHost}:${this.serverPort}`);
    this.logger.log("Port mappings:");
    for (const mapping of this.portMappings) {
      this.logger.log(`  Remote port ${mapping.remotePort} -> Local port ${mapping.localPort}`);
    }

    this.connect();
  }

  private async connect() {
    try {
      const socket = await Bun.connect({
        hostname: this.serverHost,
        port: this.serverPort,
        socket: {
          data: (socket, data) => this.handleServerData(socket, data),
          open: (socket) => this.handleServerConnect(socket),
          close: (socket) => this.handleServerDisconnect(socket),
          error: (socket, error) => {
            this.logger.error(`Server connection error: ${error}`);
          },
        },
      });

      this.serverSocket = socket;
    } catch (error) {
      this.logger.error(`Failed to connect to server: ${error}`);
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect() {
    if (!this.autoReconnect) return;
    if (this.reconnectTimer) return;

    this.logger.log(`Reconnecting in ${this.reconnectInterval / 1000} seconds...`);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, this.reconnectInterval);
  }

  private handleServerConnect(socket: Socket) {
    this.logger.log("Connected to server");

    const remotePorts = this.portMappings.map((m) => m.remotePort);
    socket.write(
      encodeMessage({
        type: MessageType.REGISTER_PORTS,
        ports: remotePorts,
      })
    );
  }

  private handleServerDisconnect(socket: Socket) {
    this.logger.log("Disconnected from server");
    this.serverSocket = null;

    for (const [connectionId, conn] of this.localConnections.entries()) {
      conn.socket.end();
      this.localConnections.delete(connectionId);
    }

    this.scheduleReconnect();
  }

  private handleServerData(socket: Socket, data: Uint8Array) {
    const combined = new Uint8Array(this.buffer.length + data.length);
    combined.set(this.buffer);
    combined.set(data, this.buffer.length);
    this.buffer = combined;

    while (this.buffer.length >= 4) {
      const length = new DataView(this.buffer.buffer, this.buffer.byteOffset).getUint32(0, false);

      if (this.buffer.length < 4 + length) {
        break;
      }

      const messageBytes = this.buffer.slice(4, 4 + length);
      this.buffer = this.buffer.slice(4 + length);

      try {
        const message = decodeMessage(messageBytes);
        this.handleMessage(message);
      } catch (error) {
        this.logger.error(`Error decoding message: ${error}`);
      }
    }
  }

  private handleMessage(message: Message) {
    switch (message.type) {
      case MessageType.PORT_ALLOCATED:
        this.logger.log(`Port ${message.port} allocated`);
        break;
      case MessageType.PORT_DENIED:
        this.logger.error(`Port ${message.port} denied: ${message.reason}`);
        break;
      case MessageType.NEW_CONNECTION:
        this.handleNewConnection(message);
        break;
      case MessageType.DATA:
        this.handleDataFromServer(message);
        break;
      case MessageType.CLOSE:
        this.handleCloseFromServer(message);
        break;
    }
  }

  private async handleNewConnection(message: NewConnectionMessage) {
    const mapping = this.portMappings.find((m) => m.remotePort === message.port);
    if (!mapping) {
      this.logger.error(`No mapping found for port ${message.port}`);
      return;
    }

    this.logger.log(
      `New connection ${message.connectionId} for port ${message.port}, forwarding to localhost:${mapping.localPort}`
    );

    try {
      const socket = await Bun.connect({
        hostname: "localhost",
        port: mapping.localPort,
        socket: {
          data: (socket, data) => this.handleLocalData(socket, data, message.connectionId),
          open: (socket) => this.handleLocalConnect(socket, message.connectionId),
          close: (socket) => this.handleLocalDisconnect(socket, message.connectionId),
          error: (socket, error) => {
            this.logger.error(`Local connection error for ${message.connectionId}: ${error}`);
          },
        },
      });

      this.localConnections.set(message.connectionId, {
        socket,
        connectionId: message.connectionId,
        port: message.port,
        buffer: new Uint8Array(0),
      });
    } catch (error) {
      this.logger.error(`Failed to connect to localhost:${mapping.localPort}: ${error}`);

      if (this.serverSocket) {
        this.serverSocket.write(
          encodeMessage({
            type: MessageType.CLOSE,
            connectionId: message.connectionId,
            port: message.port,
          })
        );
      }
    }
  }

  private handleLocalConnect(socket: Socket, connectionId: string) {
    this.logger.log(`Connected to local service for ${connectionId}`);
  }

  private handleLocalDisconnect(socket: Socket, connectionId: string) {
    const conn = this.localConnections.get(connectionId);
    if (!conn) return;

    this.logger.log(`Local connection closed: ${connectionId}`);
    this.localConnections.delete(connectionId);

    if (this.serverSocket) {
      this.serverSocket.write(
        encodeMessage({
          type: MessageType.CLOSE,
          connectionId,
          port: conn.port,
        })
      );
    }
  }

  private handleLocalData(socket: Socket, data: Uint8Array, connectionId: string) {
    const conn = this.localConnections.get(connectionId);
    if (!conn) return;

    if (!this.serverSocket) {
      this.logger.error("Server socket not available");
      return;
    }

    const message: DataMessage = {
      type: MessageType.DATA,
      connectionId,
      port: conn.port,
      data,
    };

    this.serverSocket.write(encodeMessage(message));
  }

  private handleDataFromServer(message: DataMessage) {
    const conn = this.localConnections.get(message.connectionId);
    if (!conn) {
      this.logger.error(`Connection ${message.connectionId} not found`);
      return;
    }

    conn.socket.write(message.data);
  }

  private handleCloseFromServer(message: CloseMessage) {
    const conn = this.localConnections.get(message.connectionId);
    if (!conn) return;

    this.logger.log(`Server requested close for connection ${message.connectionId}`);
    conn.socket.end();
    this.localConnections.delete(message.connectionId);
  }

  stop() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    if (this.serverSocket) {
      this.serverSocket.end();
      this.serverSocket = null;
    }

    for (const [connectionId, conn] of this.localConnections.entries()) {
      conn.socket.end();
      this.localConnections.delete(connectionId);
    }
  }
}
