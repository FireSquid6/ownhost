import { MessageType, type Message } from "../protocol";


export interface LocalConnection {
  sendData(connectionId: number, port: number, data: Uint8Array): void;
  createConnection(connectionId: number, port: number): void;
  removeConnection(connectionId: number, port: number): void;
}

export interface ControlConnection {
  sendMessage(connectinId: number, message: Message): void;
}


export class ClientHandler {
  private local: LocalConnection;
  private onError = (err: string) => {};

  constructor(local: LocalConnection, onError?: (err: string) => void) {
    this.local = local;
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
        break;
    }
  }

  handleLocalData(port: number) {

  }

  handleLocalClose(port: number) {

  }

  handleLocalOpen(connectionId: string) {

  }
}
