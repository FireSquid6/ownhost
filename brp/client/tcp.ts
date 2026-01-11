import { encodeMessage, MessageDecoder, type Message } from "../protocol";
import { Logger } from "../shared/logger";
import { ClientHandler } from "./handler";

export interface ClientOptions {
  remotePort: number;
  remoteAddress: string;
  onError?: (err: string) => void;
}

export interface LocalSocketData {
  localId: number;
  localPort: number;
}


export class TCPReverseProxyClient {
  private remoteAddress: string;
  private remotePort: number;

  private messageDecoder: MessageDecoder = new MessageDecoder();
  private controlSocket: Bun.Socket<undefined> | null = null;
  private logger = new Logger("[CLIENT] ");
  private bufferedMessages: Message[] = [];

  // connectionid -> socket
  private localSockets: Map<number, Bun.Socket<LocalSocketData>> = new Map();

  // @ts-ignore
  private handler: ClientHandler;

  // Message processing queue to ensure serial execution
  private messageProcessingQueue: Promise<void> = Promise.resolve();

  constructor(options: ClientOptions) {
    this.remotePort = options.remotePort;
    this.remoteAddress = options.remoteAddress;
    this.handler = new ClientHandler({
      sendData: this.sendData,
      createConnection: this.createConnection,
      removeConnection: this.removeConnection,
    }, {
      sendMessage: this.sendMessage
    }, options.onError)
  }


  private sendData = (connectionId: number, localPort: number, data: Uint8Array): void => {
    const connection = this.localSockets.get(connectionId);

    if (!connection) {
      this.logger.error(`Tried to send data to connection ${connectionId} on port ${localPort} which does not exist`);
      return;
    }

    connection.write(data);
  }

  private createConnection = async (connectionId: number, localPort: number): Promise<void> => {
    try {
      const connection = await Bun.connect<LocalSocketData>({
        hostname: "localhost",
        port: localPort,
        data: {
          localId: connectionId,
          localPort: localPort,
        },
        socket: {
          data: this.onLocalData,
          close: this.onLocalClose,
          open: this.onLocalOpen,
        },
      });

      this.localSockets.set(connectionId, connection);
    } catch (error) {
      this.logger.error(`Failed to connect to local service on port ${localPort}: ${error}`);
      // Notify server that connection failed
      this.handler.handleLocalClose(connectionId, localPort);
    }
  }

  private removeConnection = (connectionId: number): void => {
    const connection = this.localSockets.get(connectionId);

    if (!connection) {
      this.logger.error(`Tried to close connection ${connectionId} which doesn't exist`);
      return;
    }

    connection.close();
    this.localSockets.delete(connectionId);
  }

  private sendMessage = (message: Message): void => {
    if (!this.controlSocket) {
      this.bufferedMessages.push(message);
    } else {
      const msg = encodeMessage(message);
      this.controlSocket.write(msg);
    }
  }

  private onControlOpen = (socket: Bun.Socket) => {
    this.logger.log("Connection to control socket opened");
    for (const message of this.bufferedMessages) {
      const msg = encodeMessage(message);
      socket.write(msg);
    }
  }

  private onControlClose = (_: Bun.Socket) => {
    this.logger.log("Connection to control socket closed");
    this.controlSocket = null;

    // disconnect all
    for (const [i, socket] of this.localSockets) {
      socket.close();
      this.localSockets.delete(i);
    }
  }

  private onControlData = (_: Bun.Socket, data: Buffer) => {
    const messages = this.messageDecoder.decode(data);

    // Chain message processing to ensure serial execution
    this.messageProcessingQueue = this.messageProcessingQueue.then(async () => {
      for (const message of messages) {
        await this.handler.handleMessage(message);
      }
    });
  }

  async start() {
    try {
      this.controlSocket = await Bun.connect({
        hostname: this.remoteAddress,
        port: this.remotePort,
        socket: {
          open: this.onControlOpen,
          close: this.onControlClose,
          data: this.onControlData,
        },
      });
    } catch (e) {
      this.logger.fatalError(`Failed to start control client: ${e}`);
    }
  }


  private onLocalData = (socket: Bun.Socket<LocalSocketData>, data: Buffer) => {
    const array = new Uint8Array(data);
    this.handler.handleLocalData(socket.data.localId, socket.data.localPort, array);
  }

  private onLocalOpen = (socket: Bun.Socket<LocalSocketData>) => {
    this.logger.log(`Connection opened on port ${socket.data.localPort}`);
  }

  private onLocalClose = (socket: Bun.Socket<LocalSocketData>) => {
    this.handler.handleLocalClose(socket.data.localId, socket.data.localPort);
    this.logger.log(`Local connection ended for ${socket.data.localPort}`);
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

  stop() {
    if (this.controlSocket) {
      this.controlSocket.end();
      this.controlSocket = null;
    }

    for (const socket of this.localSockets.values()) {
      socket.end();
    }

    this.localSockets.clear();
  }

}
