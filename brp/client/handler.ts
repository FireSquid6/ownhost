import { MessageType, type Message } from "../protocol";
import { IsomorphicMap } from "../shared/IsomorphicMap";
import { Logger } from "../shared/logger";


export interface LocalConnection {
  sendData(connectionId: number, port: number, data: Uint8Array): void;
  createConnection(connectionId: number, localPort: number): Promise<void>;
  removeConnection(connectionId: number): void;
}

export interface ClientControlConnection {
  sendMessage(message: Message): void;
}

export class ClientHandler {
  private local: LocalConnection;
  private ctrl: ClientControlConnection;
  private onError = (_: string) => {};
  
  // remote -> local
  private portMap: IsomorphicMap<number, number> = new IsomorphicMap();
  private logger = new Logger("[CLIENT] ")

  constructor(local: LocalConnection, ctrl: ClientControlConnection, onError?: (err: string) => void) {
    this.local = local;
    this.ctrl = ctrl;
    if (onError) {
      this.onError = onError;
    }
  }

  async handleMessage(message: Message) {
    let localPort: number | undefined;
    switch (message.type) {
      case MessageType.NEW_CONNECTION:
        localPort = this.portMap.getValue(message.port);

        if (localPort === undefined) {
          this.logger.error(`Recieved connection request for port ${message.port} which has no local port`);
          return;
        }

        await this.local.createConnection(message.connectionId, localPort);
        break;
      case MessageType.CLOSED_CONNECTION:
        this.local.removeConnection(message.connectionId);
        break;
      case MessageType.DATA:
        localPort = this.portMap.getValue(message.port);

        if (localPort === undefined) {
          this.logger.error(`Recieved data for port ${message.port} which has no local port associated`);
          return;
        }

        this.local.sendData(message.connectionId, localPort, message.data);
        break;
      case MessageType.ERROR:
        console.error(`[CLIENT] ${message.reason}`);
        this.onError(message.reason);
        break;
    }
  }

  handleLocalData(connectionId: number, localPort: number, data: Uint8Array) {
    const remotePort = this.portMap.getKey(localPort);

    if (remotePort === undefined) {
      this.logger.error(`Recieved data for closed port ${localPort}`);
      return;
    }

    this.ctrl.sendMessage({
      type: MessageType.DATA,
      port: remotePort,
      connectionId,
      data,
    });
  }

  handleLocalClose(connectionId: number, localPort: number) {
    const remotePort = this.portMap.getKey(localPort);

    if (remotePort === undefined) {
      this.logger.error(`Recieved data for closed port ${localPort}`);
      return;
    }

    this.ctrl.sendMessage({
      type: MessageType.CLOSED_CONNECTION,
      port: remotePort,
      connectionId,
    })
  }

  openPort(local: number, remote: number, authToken?: string) {
    this.ctrl.sendMessage({
      type: MessageType.OPEN_PORT,
      port: remote,
      authToken,
    });

    this.portMap.set(remote, local);
  }

  closePort(local: number) {
    const remotePort = this.portMap.getKey(local);
    if (remotePort === undefined) {
      return;
    }

    this.ctrl.sendMessage({
      type: MessageType.CLOSE_PORT,
      port: remotePort,
    });
  }
}
