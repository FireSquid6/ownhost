import { MessageType, type Message } from "../protocol";


export interface LocalConnection {
  sendData(connectionId: number, port: number, data: Uint8Array): void;
  createConnection(connectionId: number, port: number): void;
  removeConnection(connectionId: number, port: number): void;
}

export interface ClientControlConnection {
  sendMessage(message: Message): void;
}

export class ClientHandler {
  private local: LocalConnection;
  private ctrl: ClientControlConnection;
  private onError = (_: string) => {};

  constructor(local: LocalConnection, ctrl: ClientControlConnection, onError?: (err: string) => void) {
    this.local = local;
    this.ctrl = ctrl;
    if (onError) {
      this.onError = onError;
    }
  }

  handleMessage(message: Message) {
    switch (message.type) {
      case MessageType.NEW_CONNECTION:
        this.local.createConnection(message.connectionId, message.port)
        break;
      case MessageType.CLOSED_CONNECTION:
        this.local.removeConnection(message.connectionId, message.port)
        break;
      case MessageType.DATA:
        this.local.sendData(message.connectionId, message.port, message.data);
        break;
      case MessageType.ERROR:
        console.error(`[CLIENT] ${message.reason}`);
        this.onError(message.reason);
        break;
    }
  }

  handleLocalData(connectionId: number, port: number, data: Uint8Array) {
    this.ctrl.sendMessage({
      type: MessageType.DATA,
      port,
      connectionId,
      data,
    });
  }

  handleLocalClose(connectionId: number, port: number) {
    this.ctrl.sendMessage({
      type: MessageType.CLOSED_CONNECTION,
      port,
      connectionId,
    })

  }
}
