import { TCPReverseProxyServer } from './tcp';
import { UDPReverseProxyServer } from './udp';
import type { PortRange } from '../shared/portrange';
import type { CheckAuthentication } from './handler';

export interface UnifiedServerOptions {
  controlPort: number;
  allowedPorts: PortRange;
  checkAuthentication?: CheckAuthentication;
}

export class UnifiedReverseProxyServer {
  private tcpServer: TCPReverseProxyServer;
  private udpServer: UDPReverseProxyServer;

  constructor(options: UnifiedServerOptions) {
    this.tcpServer = new TCPReverseProxyServer({
      controlPort: options.controlPort,
      allowedPorts: options.allowedPorts,
      checkAuthentication: options.checkAuthentication,
    });

    this.udpServer = new UDPReverseProxyServer({
      controlPort: options.controlPort,
      allowedPorts: options.allowedPorts,
      checkAuthentication: options.checkAuthentication,
    });
  }

  stop() {
    this.tcpServer.stop();
    this.udpServer.stop();
  }
}
