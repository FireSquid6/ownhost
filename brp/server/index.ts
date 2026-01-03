import { TCPReverseProxyServer } from './tcp';
import { UDPReverseProxyServer } from './udp';
import type { PortRange } from '../shared/portrange';

export interface UnifiedServerOptions {
  controlPort: number;
  allowedPorts: PortRange;
}

export class UnifiedReverseProxyServer {
  private tcpServer: TCPReverseProxyServer;
  private udpServer: UDPReverseProxyServer;

  constructor(options: UnifiedServerOptions) {
    this.tcpServer = new TCPReverseProxyServer({
      controlPort: options.controlPort,
      allowedPorts: options.allowedPorts,
    });

    this.udpServer = new UDPReverseProxyServer({
      controlPort: options.controlPort,
      allowedPorts: options.allowedPorts,
    });
  }

  stop() {
    this.tcpServer.stop();
    this.udpServer.stop();
  }
}
