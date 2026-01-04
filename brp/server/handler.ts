import { MessageType, type Message } from "../protocol";
import type { PortRange } from "../shared/portrange";
import { BidirectionalMap } from "../shared/bidirectionalMap";
import { Logger } from "../shared/logger";



export interface ControlConnection {
  sendMessage(connectionId: number, message: Message): void;
}

export interface ProxyConnection {
  sendData(connectionId: number, data: Uint8Array): void;
  closeConnection(connectionId: number, port: number): void;
  openPort(port: number): void;
  closePort(port: number): void;
}

export type CheckAuthentication = (token: string, port: number) => Promise<boolean>;


export class ServerHandler {
  // port -> connectionId (connid on the control)
  private portOwners: BidirectionalMap<number, number> = new BidirectionalMap(); 
  private ctrl: ControlConnection;
  private proxy: ProxyConnection;
  private allowedPorts: PortRange;
  private logger = new Logger("[SERVER] ")
  private checkAuthentication?: CheckAuthentication; 


  constructor(ctrl: ControlConnection, proxy: ProxyConnection, allowedPorts: PortRange, auth?: CheckAuthentication) {
    this.ctrl = ctrl;
    this.proxy = proxy;
    this.allowedPorts = allowedPorts;

    if (auth) {
      this.checkAuthentication = auth;
    }
  }

  handleProxyData(proxyId: number, port: number, data: Uint8Array) {
    // get the client connected to the port
    // send a message
    const ownerId = this.portOwners.getValue(port);

    if (ownerId !== undefined) {
      // send a message to the owner, specifying the id that it came from
      this.ctrl.sendMessage(ownerId, {
        type: MessageType.DATA,
        connectionId: proxyId,
        data,
        port: port,
      });
    } else {
      // otherwise, we need to close the connection (since there's nothing to do)
      this.proxy.closeConnection(proxyId, port);

    }
  }

  handleProxyOpen(proxyId: number, port: number) {
    this.logger.log(`New proxy connection: ${proxyId} on port: ${port}`);
    const ownerId = this.portOwners.getValue(port);

    if (ownerId === undefined) {
      this.logger.error(`Connection closed, no port owner for port ${port}`);
      this.proxy.closeConnection(proxyId, port);
      return;
    }

    this.ctrl.sendMessage(ownerId, {
      type: MessageType.NEW_CONNECTION,
      connectionId: proxyId,
      port: port,
    });

  }

  handleProxyClose(proxyId: number, port: number) {
    this.logger.log(`Closed proxy connection: ${proxyId}`);
    const ownerId = this.portOwners.getValue(port);

    if (ownerId === undefined) {
      // nothing to do
      return;
    }

    this.ctrl.sendMessage(ownerId, {
      type: MessageType.CLOSED_CONNECTION,
      connectionId: proxyId,
      port: port,
    });
  }

  handleControlClose(ctrlId: number) {
    const ports = this.portOwners.getKeys(ctrlId);
    for (const p of ports) {
      this.portOwners.delete(p);
      this.proxy.closePort(p);
    }
  }

  async handleMessage(ctrlId: number, message: Message) {
    switch (message.type) {
      case MessageType.OPEN_PORT:
        if (this.portOwners.keyExists(message.port)) {
          this.ctrl.sendMessage(ctrlId, {
            type: MessageType.ERROR,
            reason: `Port ${message.port} is already in use`,
          })
          return;
        } 

        if (!this.allowedPorts.has(message.port)) {
          this.ctrl.sendMessage(ctrlId, {
            type: MessageType.ERROR,
            reason: `Port ${message.port} is not in the allowed range of ports`,
          });
        }

        // TODO - send a request to the auth server and check if this port can be allocated
        if (this.checkAuthentication) {
          if (!message.authToken) {
            this.ctrl.sendMessage(ctrlId, {
              type: MessageType.ERROR,
              reason: `An authentication token is required`,
            });
            return;
          }

          const ok = await this.checkAuthentication(message.authToken, message.port);
          if (!ok) {
            this.ctrl.sendMessage(ctrlId, {
              type: MessageType.ERROR,
              reason: `Authentication failed. Your token is invalid.`,
            });
            return;
          }
        }

        this.portOwners.set(message.port, ctrlId);
        this.proxy.openPort(message.port);
        this.logger.log(`Port ${message.port} opened`);

        break;
      case MessageType.CLOSE_PORT:
        const ownerId = this.portOwners.getValue(message.port);

        if (ctrlId !== ownerId || ownerId === undefined) {
          this.ctrl.sendMessage(ctrlId, {
            type: MessageType.ERROR,
            reason: `You are not the owner of port ${message.port}`,
          });
          return;
        }

        this.portOwners.delete(message.port);
        this.proxy.closePort(message.port);

        break;
      case MessageType.DATA:
        this.proxy.sendData(message.connectionId, message.data);
        break;
      case MessageType.CLOSED_CONNECTION:
        this.proxy.closeConnection(message.connectionId, message.port);
        break;
    }
  }
}
