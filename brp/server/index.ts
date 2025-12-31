import type { Socket } from "bun";
import type {
  Message,
  RegisterPortsMessage,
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

interface ClientConnection {
  socket: Socket;
  allocatedPorts: Set<number>;
  buffer: Uint8Array;
}

interface ProxyConnection {
  socket: Socket;
  clientSocket: Socket;
  connectionId: string;
  port: number;
}

export class ReverseProxyServer {
  private controlPort: number;
  private allowedPorts: Set<number>;
  private clients: Map<Socket, ClientConnection> = new Map();
  private portAllocations: Map<number, Socket> = new Map();
  private proxyConnections: Map<string, ProxyConnection> = new Map();
  private proxyServers: Map<number, any> = new Map();
  //@ts-expect-error we do explicitly define it in the constructor
  private tcpSocket: Bun.TCPSocketListener<undefined>;
  private logger: Logger;

  constructor(controlPort: number, allowedPorts: number[]) {
    this.controlPort = controlPort;
    this.allowedPorts = new Set(allowedPorts);
    this.logger = new Logger("[SERVER] ");
  }

  async start() {
    this.logger.log(`Starting reverse proxy server on control port ${this.controlPort}`);
    this.logger.log(`Allowed ports: ${Array.from(this.allowedPorts).join(", ")}`);

    this.tcpSocket = Bun.listen({
      hostname: "0.0.0.0",
      port: this.controlPort,
      socket: {
        data: (socket, data) => this.handleClientData(socket, data),
        open: (socket) => this.handleClientConnect(socket),
        close: (socket) => this.handleClientDisconnect(socket),
        error: (socket, error) => {
          this.logger.error(`Client socket error: ${error}`);
        },
      },
    });

    this.logger.log(`Control server listening on port ${this.controlPort}`);
  }

  stop() {
    this.tcpSocket.stop();
    this.logger.log("Stopped reverse proxy server");
  }

  private handleClientConnect(socket: Socket) {
    this.logger.log("New client connected");
    this.clients.set(socket, {
      socket,
      allocatedPorts: new Set(),
      buffer: new Uint8Array(0),
    });
  }

  private handleClientDisconnect(socket: Socket) {
    this.logger.log("Client disconnected");
    const client = this.clients.get(socket);
    if (!client) return;

    for (const port of client.allocatedPorts) {
      this.logger.log(`Deallocating port ${port}`);
      this.portAllocations.delete(port);
      const server = this.proxyServers.get(port);
      if (server) {
        server.stop();
        this.proxyServers.delete(port);
      }
    }

    this.clients.delete(socket);
  }

  private handleClientData(socket: Socket, data: Uint8Array) {
    const client = this.clients.get(socket);
    if (!client) return;

    const combined = new Uint8Array(client.buffer.length + data.length);
    combined.set(client.buffer);
    combined.set(data, client.buffer.length);
    client.buffer = combined;

    while (client.buffer.length >= 4) {
      const length = new DataView(client.buffer.buffer, client.buffer.byteOffset).getUint32(0, false);

      if (client.buffer.length < 4 + length) {
        break;
      }

      const messageBytes = client.buffer.slice(4, 4 + length);
      client.buffer = client.buffer.slice(4 + length);

      try {
        const message = decodeMessage(messageBytes);
        this.handleMessage(socket, message);
      } catch (error) {
        this.logger.error(`Error decoding message: ${error}`);
      }
    }
  }

  private handleMessage(socket: Socket, message: Message) {
    switch (message.type) {
      case MessageType.REGISTER_PORTS:
        this.handleRegisterPorts(socket, message);
        break;
      case MessageType.DATA:
        this.handleDataFromClient(socket, message);
        break;
      case MessageType.CLOSE:
        this.handleCloseFromClient(socket, message);
        break;
    }
  }

  private handleRegisterPorts(socket: Socket, message: RegisterPortsMessage) {
    const client = this.clients.get(socket);
    if (!client) return;

    for (const port of message.ports) {
      if (!this.allowedPorts.has(port)) {
        this.logger.log(`Port ${port} not in allowed list`);
        socket.write(
          encodeMessage({
            type: MessageType.PORT_DENIED,
            port,
            reason: "Port not in allowed list",
          })
        );
        continue;
      }

      if (this.portAllocations.has(port)) {
        this.logger.log(`Port ${port} already allocated`);
        socket.write(
          encodeMessage({
            type: MessageType.PORT_DENIED,
            port,
            reason: "Port already allocated",
          })
        );
        continue;
      }

      this.allocatePort(socket, port);
    }
  }

  private allocatePort(clientSocket: Socket, port: number) {
    const client = this.clients.get(clientSocket);
    if (!client) return;

    this.logger.log(`Allocating port ${port} to client`);
    this.portAllocations.set(port, clientSocket);
    client.allocatedPorts.add(port);

    const server = Bun.listen({
      hostname: "0.0.0.0",
      port,
      socket: {
        data: (socket, data) => this.handleProxyData(socket, data, port),
        open: (socket) => this.handleProxyConnect(socket, port, clientSocket),
        close: (socket) => this.handleProxyDisconnect(socket, port),
        error: (socket, error) => {
          this.logger.error(`Proxy socket error on port ${port}: ${error}`);
        },
      },
    });

    this.proxyServers.set(port, server);

    clientSocket.write(
      encodeMessage({
        type: MessageType.PORT_ALLOCATED,
        port,
      })
    );

    this.logger.log(`Proxy server listening on port ${port}`);
  }

  private handleProxyConnect(socket: Socket, port: number, clientSocket: Socket) {
    const connectionId = crypto.randomUUID();
    this.logger.log(`New connection on port ${port}, ID: ${connectionId}`);

    this.proxyConnections.set(connectionId, {
      socket,
      clientSocket,
      connectionId,
      port,
    });

    const message: NewConnectionMessage = {
      type: MessageType.NEW_CONNECTION,
      connectionId,
      port,
    };

    clientSocket.write(encodeMessage(message));
  }

  private handleProxyDisconnect(socket: Socket, port: number) {
    let connectionId: string | null = null;

    for (const [id, conn] of this.proxyConnections.entries()) {
      if (conn.socket === socket) {
        connectionId = id;
        break;
      }
    }

    if (!connectionId) return;

    this.logger.log(`Connection closed: ${connectionId} on port ${port}`);
    const conn = this.proxyConnections.get(connectionId);

    if (conn) {
      conn.clientSocket.write(
        encodeMessage({
          type: MessageType.CLOSE,
          connectionId,
          port,
        })
      );
      this.proxyConnections.delete(connectionId);
    }
  }

  private handleProxyData(socket: Socket, data: Uint8Array, port: number) {
    let connectionId: string | null = null;

    for (const [id, conn] of this.proxyConnections.entries()) {
      if (conn.socket === socket) {
        connectionId = id;
        break;
      }
    }

    if (!connectionId) {
      this.logger.error("Received data for unknown connection");
      return;
    }

    const conn = this.proxyConnections.get(connectionId);
    if (!conn) return;

    const message: DataMessage = {
      type: MessageType.DATA,
      connectionId,
      port,
      data,
    };

    conn.clientSocket.write(encodeMessage(message));
  }

  private handleDataFromClient(socket: Socket, message: DataMessage) {
    const conn = this.proxyConnections.get(message.connectionId);
    if (!conn) {
      this.logger.error(`Connection ${message.connectionId} not found`);
      return;
    }

    conn.socket.write(message.data);
  }

  private handleCloseFromClient(socket: Socket, message: CloseMessage) {
    const conn = this.proxyConnections.get(message.connectionId);
    if (!conn) return;

    this.logger.log(`Client requested close for connection ${message.connectionId}`);
    conn.socket.end();
    this.proxyConnections.delete(message.connectionId);
  }
}
