import { encodeMessage, MessageDecoder, type Message } from "../protocol";
import { Logger } from "../shared/logger";
import { ClientHandler } from "./handler";

export interface ClientOptions {
  remotePort: number;
  remoteAddress: string;
}

export interface LocalSocketData {
  localId: number;
}


export class TCPReverseProxyClient {
  private remoteAddress: string;
  private remotePort: number;

  private messageDecoder: MessageDecoder = new MessageDecoder();
  private controlSocket: Bun.Socket<undefined> | null = null;
  private logger = new Logger("[CLIENT] ");

  // connectionid -> socket
  private localSockets: Map<number, Bun.Socket<LocalSocketData>> = new Map();

  // @ts-ignore
  private handler: ClientHandler;

  constructor(options: ClientOptions) {
    this.remotePort = options.remotePort;
    this.remoteAddress = options.remoteAddress;
    this.handler = new ClientHandler({
      sendData: this.sendData,
      createConnection: this.createConnection,
      removeConnection: this.removeConnection,
    }, {
      sendMessage: this.sendMessage
    })
  }

  
  private sendData(connectionId: number, localPort: number, data: Uint8Array): void {
    const connection = this.localSockets.get(connectionId);

    if (!connection) {
      this.logger.error(`Tried to send data to connection ${connectionId} on port ${localPort} which does not exist`);
      return;
    }

    connection.write(data);
  }

  private async createConnection(connectionId: number, localPort: number): Promise<void> {
    const connection = await Bun.connect<LocalSocketData>({
      hostname: "localhost",
      port: localPort,
      data: {
        localId: connectionId,
      },
      socket: {
        data: (s, d) => this.onLocalData(s, d),
        close: (s) => this.onLocalClose(s),
        open: (s) => this.onLocalOpen(s),
      },
    });

    this.localSockets.set(connectionId, connection);
  }

  private removeConnection(connectionId: number): void {
    const connection = this.localSockets.get(connectionId);
    
    if (!connection) {
      this.logger.error(`Tried to close connection ${connectionId} which doesn't exist`);
      return;
    }

    connection.close();
    this.localSockets.delete(connectionId);
  }

  private sendMessage(message: Message): void {
    if (!this.controlSocket) {
      console.error(`Tried to send messages on the control socket which is closed`);
      return;
    }

    const msg = encodeMessage(message);
    this.controlSocket.write(msg);
  }

  private onControlOpen(_: Bun.Socket) {
    this.logger.log("Connection to control socket opened");
  }

  private onControlClose(_: Bun.Socket) {
    this.logger.log("Connection to control socket closed");
    this.controlSocket = null;
  }

  private onControlData(_: Bun.Socket, data: Buffer) {
    const messages = this.messageDecoder.decode(data);
    
    for (const message of messages) {
      this.handler.handleMessage(message);
    }
  }

  async start() {
    try {
      this.controlSocket = await Bun.connect({
        hostname: this.remoteAddress,
        port: this.remotePort,
        socket: {
          open: (socket) => this.onControlOpen(socket),
          close: (socket) => this.onControlClose(socket),
          data: (socket, data) => this.onControlData(socket, data),
        },
      });
    } catch (e) {
      this.logger.fatalError(`Failed to start control client: ${e}`);
    }
  }

  private onLocalData(socket: Bun.Socket<LocalSocketData>, data: Buffer) {
    const array = new Uint8Array(data);
    this.handler.handleLocalData(socket.data.localId, socket.localPort, array);
  }

  private onLocalOpen(socket: Bun.Socket<LocalSocketData>) {
    this.logger.log(`Connection opened on port ${socket.localPort}`);
  }

  private onLocalClose(socket: Bun.Socket<LocalSocketData>) {
    this.handler.handleLocalClose(socket.data.localId, socket.localPort);
    this.logger.log(`Local connection ended fore ${socket.localPort}`);
  }

  openPort(local: number, remote: number) {
    if (!this.controlSocket) {
      this.logger.fatalError("Tried to open a port before the connection was made");
    }
    this.handler.openPort(local, remote);
  }

  closePort(local: number) {
    if (!this.controlSocket) {
      this.logger.fatalError("Tried to close a port before the connection was made");
    }
    this.handler.closePort(local);
  }

}
