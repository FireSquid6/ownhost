import type { TCPSocketListener } from "bun";
import type { PortRange } from "../shared/portrange";
import { IDGenerator } from "../shared/IDGenerator";
import { ServerHandler } from "./handler";
import { encodeMessage, MessageDecoder, type Message } from "../protocol";
import { Arraymap } from "../shared/arraymap";
import { Logger } from "../shared/logger";

export interface ServerOptions {
  controlPort: number;
  allowedPorts: PortRange;
}

export interface ControlSocketData {
  controlId: number;
}

export interface ProxySocketData {
  proxyId: number;
}


export class TCPReverseProxyServer {
  private controlPort: number;
  private allowedPorts: PortRange;
  private controlListener: TCPSocketListener<ControlSocketData>;
  private handler: ServerHandler;
  private generator: IDGenerator = new IDGenerator();
  private logger = new Logger("[SERVER] ")
  private decoders: Map<number, MessageDecoder> = new Map();


  // port -> Listener
  private proxyListeners: Map<number, TCPSocketListener<ProxySocketData>> = new Map();
  // id -> socket
  private controlSockets: Map<number, Bun.Socket<ControlSocketData>> = new Map();
  // id -> socket
  private proxySockets: Map<number, Bun.Socket<ProxySocketData>> = new Map();
  // port -> id[]
  private portToIds: Arraymap<number, number> = new Arraymap();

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
    )

    // TODO - handle error
    this.controlListener = Bun.listen<ControlSocketData>({
      hostname: "0.0.0.0",
      port: this.controlPort,
      socket: {
        open: this.onControlOpen,
        close: this.onControlClose,
        data: this.onControlData,
      }
    });

    this.logger.log(`Server listening on control port ${this.controlPort}`);
  }

  stop() {
    this.controlListener.stop();
    // TODO - restart all other instance vars

  }

  private sendMessage = (ctrlId: number, message: Message) => {
    const msg = encodeMessage(message);
    const socket = this.controlSockets.get(ctrlId);

    if (!socket) {
      this.logger.error(`[SERVER] Error: Tried to send message to ${ctrlId} but has no socket`);
      return;
    }

    socket.write(msg);
  }

  private sendData = (proxyId: number, data: Uint8Array) => {
    const socket = this.proxySockets.get(proxyId);
    if (!socket) {
      this.logger.error(`[SERVER] Error: Tried to write data to proxyId ${proxyId} which does not exist`);
      return;
    }
    socket.write(data);
  }

  private closeConnection = (proxyId: number, port: number) => {
    const socket = this.proxySockets.get(proxyId);
    if (!socket) {
      return;
    }

    socket.close();
    this.generator.relinquish(socket.data.proxyId);
  }

  private closePort = (port: number) => {
    const ids = this.portToIds.get(port);

    for (const id of ids) {
      this.generator.relinquish(id);
      const socket = this.proxySockets.get(id);
      if (socket) {
        socket.close();
      }
      this.proxySockets.delete(id);
    }

    const listener = this.proxyListeners.get(port);
    if (listener) {
      this.proxyListeners.delete(port);
      listener.stop();
    }
  }

  private openPort = (port: number) => {
    // TODO - handle error
    const listener = Bun.listen<ProxySocketData>({
      hostname: "0.0.0.0",
      port,
      socket: {
        open: this.onProxyOpen,
        close: this.onProxyClose,
        data:  this.onProxyData,
      }
    });

    this.proxyListeners.set(port, listener);
  }

  private onControlOpen = (socket: Bun.Socket<ControlSocketData>) => {
    const id = this.generator.get();
    socket.data = {
      controlId: id,
    }
    this.controlSockets.set(id, socket);
  }

  private onControlClose = (socket: Bun.Socket<ControlSocketData>) => {
    this.handler.handleControlClose(socket.data.controlId);
    this.decoders.delete(socket.data.controlId);
  }

  private onControlData = async (socket: Bun.Socket<ControlSocketData>, data: Buffer) => {
    if (!this.decoders.has(socket.data.controlId)) {
      this.decoders.set(socket.data.controlId, new MessageDecoder);
    }
    const decoder = this.decoders.get(socket.data.controlId)!;
    const messages = decoder.decode(new Uint8Array(data));

    for (const message of messages) {
      await this.handler.handleMessage(socket.data.controlId, message);
    }
  }

  private onProxyData = (socket: Bun.Socket<ProxySocketData>, data: Uint8Array) => {
    this.handler.handleProxyData(socket.data.proxyId, socket.localPort, data);
  }

  private onProxyOpen = (socket: Bun.Socket<ProxySocketData>) => {
    const id = this.generator.get();
    socket.data = {
      proxyId: id,
    }

    console.log("onProxyOpen: socket.localPort type:", typeof socket.localPort, "value:", socket.localPort);
    this.portToIds.push(socket.localPort, id);
    this.proxySockets.set(id, socket);
    this.handler.handleProxyOpen(id, socket.localPort);
  }

  private onProxyClose = (socket: Bun.Socket<ProxySocketData>) => {
    this.handler.handleProxyClose(socket.data.proxyId, socket.localPort);
  }
}
