import type { TCPSocketListener } from "bun";
import { randomUUIDv7 } from "bun";
import { Logger } from "../shared/logger";


export interface SocketData {
  id: string;
}

const logger = new Logger("SERVER: ")


export class TCPReverseProxyServer {
  private controlPort: number;
  private controlSocket: TCPSocketListener<SocketData>;
  // maps the ports to the socket that should use it
  private socketMap: Map<number, Bun.Socket> = new Map();
  private claimsMap: Map<number, string> = new Map();

  // the map of port -> the listener for that port
  private listenersMap: Map<number, TCPSocketListener<undefined>> = new Map();


  constructor(controlPort: number, availablePorts: number[]) {
    this.controlPort = controlPort;
    
    this.controlSocket = Bun.listen<SocketData>({
      hostname: "localhost",
      port: this.controlPort,
      socket: {
        data: this.handleClientMessage,
        open: this.handleClientOpen,
        close: this.handleClientClose,
        error: this.handleClientError,
      }
    });

    for (const port of availablePorts) {
      this.openProxyPort(port);
    }

  }

  private openProxyPort(port: number) {
    const listener = Bun.listen({
      hostname: "localhost",
      port: port,

      socket: {
        data: this.handleProxyMessage,
        error: this.handleProxyError,
        open: this.handleProxyOpen,
        close: this.handleProxyClose,
      }
    });
    this.listenersMap.set(port, listener);
  }

  handleProxyMessage(socket: Bun.Socket<undefined>, data: Buffer<ArrayBufferLike>) {
    const clientSocket = this.socketMap.get(socket.localPort);

    if (!clientSocket) {
      logger.error(`No listener found for port ${socket.localPort}`);
    }

  }

  handleProxyOpen(socket: Bun.Socket<undefined>) {

  }

  handleProxyClose(socket: Bun.Socket<undefined>) {

  }
  handleProxyError(socket: Bun.Socket<undefined>, error: Error) {

  }

  handleClientMessage(socket: Bun.Socket<SocketData>, data: Buffer<ArrayBufferLike>) {
    // parse the message into one of:
    // - OPEN PORT (port)
    // - CLOSE PORT (port)

  }

  handleClientOpen(socket: Bun.Socket<SocketData>) {
    socket.data.id = randomUUIDv7();
    // TODO - check authentication
  }

  handleClientError(socket: Bun.Socket<SocketData>, error: Error) {
    // TODO - clear out all assigned ports 

  }
  handleClientClose(socket: Bun.Socket<SocketData>) {

  }

}
