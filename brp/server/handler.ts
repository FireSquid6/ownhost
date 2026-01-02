import { MessageType, type Message } from "../protocol";



export interface ControlConnection {
  sendMessage(connectionId: number, message: Message): void;
}

export interface ProxyConnection {
  sendData(connectionId: number, port: number, data: Uint8Array): void;
  closeConnection(connectionId: number, port: number): void;
}

export class ServerHandler {
  private portOwners: Map<number, number> = new Map(); // map of port -> the connectionId that owns it
  private ctrl: ControlConnection
  private proxy: ProxyConnection

  constructor(ctrl: ControlConnection, proxy: ProxyConnection) {
    this.ctrl = ctrl;
    this.proxy = proxy;
  }

  handleProxyData(proxyId: number, port: number, data: Uint8Array) {
    // get the client connected to the port
    // send a message
    const ownerId = this.portOwners.get(port);

    if (ownerId) {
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

  async handleMessage(ctrlId: number, message: Message) {
    switch (message.type) {
      case MessageType.OPEN_PORT:
        if (this.portOwners.has())

        break;
      case MessageType.CLOSE_PORT:

        break;
      case MessageType.DATA:
        if (!message.data) {
          // TOOD - error message because no data in message
          return;
        }
        
        this.proxy.sendData(message.connectionId, message.port, message.data);
        break;
      case MessageType.NEW_CONNECTION:
        // TODO - error (client shouldn't send this message to the server)
        break;
    }
  }
}
