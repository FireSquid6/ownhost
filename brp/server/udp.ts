import type { PortRange } from "../shared/portrange";
import { IDGenerator } from "../shared/IDGenerator";
import { ServerHandler, type CheckAuthentication } from "./handler";
import { encodeMessage, MessageDecoder, type Message } from "../protocol";
import { Arraymap } from "../shared/arraymap";
import { Logger } from "../shared/logger";

export interface ServerOptions {
  controlPort: number;
  allowedPorts: PortRange;
  checkAuthentication?: CheckAuthentication;
}

interface ClientInfo {
  address: string;
  port: number;
  controlId: number;
  decoder: MessageDecoder;
}

interface ProxyConnectionInfo {
  address: string;
  port: number;
  proxyId: number;
  lastActivity: number;
}

export class UDPReverseProxyServer {
  private controlPort: number;
  private allowedPorts: PortRange;
  private controlListener: any; // Bun UDP socket
  private handler: ServerHandler;
  private generator: IDGenerator = new IDGenerator();
  private logger = new Logger("[UDP-SERVER] ");

  // Track clients by "address:port" string
  private clients: Map<string, ClientInfo> = new Map();

  // port -> socket
  private proxyListeners: Map<number, any> = new Map(); // Bun UDP sockets

  // Track proxy connections by "proxyPort:remoteAddr:remotePort" string
  private proxyConnections: Map<string, ProxyConnectionInfo> = new Map();

  // proxyId -> connection key
  private proxyIdToKey: Map<number, string> = new Map();

  // port -> proxyId[]
  private portToIds: Arraymap<number, number> = new Arraymap();

  // Cleanup interval for idle connections
  private cleanupInterval: Timer;
  private readonly IDLE_TIMEOUT = 60000; // 60 seconds

  constructor(options: ServerOptions) {
    this.controlPort = options.controlPort;
    this.allowedPorts = options.allowedPorts;

    this.handler = new ServerHandler(
      {
        sendMessage: this.sendMessage,
      },
      {
        sendData: this.sendData,
        openPort: this.openPort,
        closePort: this.closePort,
        closeConnection: this.closeConnection,
      },
      this.allowedPorts,
      options.checkAuthentication,
    );

    // Initialize control listener synchronously - note: in constructor
    this.startControlListener();

    // Start cleanup interval
    this.cleanupInterval = setInterval(() => this.cleanupIdleConnections(), 10000);
  }

  private async startControlListener() {
    this.controlListener = await Bun.udpSocket({
      port: this.controlPort,
      hostname: "0.0.0.0",
      socket: {
        data: this.onControlData,
      },
    });

    this.logger.log(`UDP Server listening on control port ${this.controlPort}`);
  }

  stop() {
    clearInterval(this.cleanupInterval);
    this.controlListener.close();

    for (const listener of this.proxyListeners.values()) {
      listener.close();
    }

    this.proxyListeners.clear();
    this.clients.clear();
    this.proxyConnections.clear();
    this.proxyIdToKey.clear();
  }

  private getClientKey(address: string, port: number): string {
    return `${address}:${port}`;
  }

  private getProxyKey(proxyPort: number, remoteAddr: string, remotePort: number): string {
    return `${proxyPort}:${remoteAddr}:${remotePort}`;
  }

  private sendMessage = (ctrlId: number, message: Message) => {
    // Find client by control ID
    for (const [key, client] of this.clients.entries()) {
      if (client.controlId === ctrlId) {
        const msg = encodeMessage(message);
        const [address, portStr] = key.split(':');
        this.controlListener.send(msg, parseInt(portStr!), address!);
        return;
      }
    }

    this.logger.error(`Tried to send message to ${ctrlId} but client not found`);
  }

  private sendData = (proxyId: number, data: Uint8Array) => {
    const connectionKey = this.proxyIdToKey.get(proxyId);

    if (!connectionKey) {
      this.logger.error(`Tried to write data to proxyId ${proxyId} which does not exist`);
      return;
    }

    const connection = this.proxyConnections.get(connectionKey);
    if (!connection) {
      this.logger.error(`Connection info not found for key ${connectionKey}`);
      return;
    }

    const parts = connectionKey.split(':');
    const proxyPort = parseInt(parts[0]!);
    const listener = this.proxyListeners.get(proxyPort);

    if (!listener) {
      this.logger.error(`Proxy listener not found for port ${proxyPort}`);
      return;
    }

    listener.send(data, connection.port, connection.address);
    connection.lastActivity = Date.now();
  }

  private closeConnection = (proxyId: number, port: number) => {
    const connectionKey = this.proxyIdToKey.get(proxyId);

    if (connectionKey) {
      this.proxyConnections.delete(connectionKey);
      this.proxyIdToKey.delete(proxyId);
    }

    this.portToIds.remove(port, proxyId);
    this.generator.relinquish(proxyId);
  }

  private closePort = (port: number) => {
    const ids = this.portToIds.get(port);

    for (const id of ids) {
      const connectionKey = this.proxyIdToKey.get(id);
      if (connectionKey) {
        this.proxyConnections.delete(connectionKey);
        this.proxyIdToKey.delete(id);
      }
      this.generator.relinquish(id);
    }

    this.portToIds.delete(port);

    const listener = this.proxyListeners.get(port);
    if (listener) {
      this.proxyListeners.delete(port);
      listener.close();
    }
  }

  private openPort = async (port: number) => {
    const listener = await Bun.udpSocket({
      hostname: "0.0.0.0",
      port,
      socket: {
        data: (socket, data, _port, address) => {
          this.onProxyData(port, data, address, _port);
        },
      },
    });

    this.proxyListeners.set(port, listener);
  }

  private onControlData = (socket: any, data: Buffer, port: number, address: string) => {
    const clientKey = this.getClientKey(address, port);

    let client = this.clients.get(clientKey);
    if (!client) {
      // New client
      const controlId = this.generator.get();
      client = {
        address,
        port,
        controlId,
        decoder: new MessageDecoder(),
      };
      this.clients.set(clientKey, client);
    }

    const messages = client.decoder.decode(new Uint8Array(data));

    for (const message of messages) {
      this.handler.handleMessage(client.controlId, message);
    }
  }

  private onProxyData = (proxyPort: number, data: Uint8Array, address: string, port: number) => {
    const connectionKey = this.getProxyKey(proxyPort, address, port);

    let connection = this.proxyConnections.get(connectionKey);

    if (!connection) {
      // New proxy connection
      const proxyId = this.generator.get();
      connection = {
        address,
        port,
        proxyId,
        lastActivity: Date.now(),
      };

      this.proxyConnections.set(connectionKey, connection);
      this.proxyIdToKey.set(proxyId, connectionKey);
      this.portToIds.push(proxyPort, proxyId);

      this.handler.handleProxyOpen(proxyId, proxyPort);
    }

    connection.lastActivity = Date.now();
    this.handler.handleProxyData(connection.proxyId, proxyPort, data);
  }

  private cleanupIdleConnections() {
    const now = Date.now();
    const toRemove: string[] = [];

    for (const [key, connection] of this.proxyConnections.entries()) {
      if (now - connection.lastActivity > this.IDLE_TIMEOUT) {
        toRemove.push(key);
      }
    }

    for (const key of toRemove) {
      const connection = this.proxyConnections.get(key);
      if (connection) {
        const parts = key.split(':');
        const proxyPort = parseInt(parts[0]!);
        this.handler.handleProxyClose(connection.proxyId, proxyPort);
        this.closeConnection(connection.proxyId, proxyPort);
      }
    }
  }
}
