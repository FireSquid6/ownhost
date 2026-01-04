import { TCPReverseProxyClient } from './tcp';
import { UDPReverseProxyClient } from './udp';

export interface UnifiedClientOptions {
  remotePort: number;
  remoteAddress: string;
}

export type Protocol = 'tcp' | 'udp' | 'both';

export class UnifiedReverseProxyClient {
  private tcpClient: TCPReverseProxyClient;
  private udpClient: UDPReverseProxyClient;

  constructor(options: UnifiedClientOptions) {
    this.tcpClient = new TCPReverseProxyClient({
      remotePort: options.remotePort,
      remoteAddress: options.remoteAddress,
    });

    this.udpClient = new UDPReverseProxyClient({
      remotePort: options.remotePort,
      remoteAddress: options.remoteAddress,
    });
  }

  async start() {
    await this.tcpClient.start();
    await this.udpClient.start();
  }

  stop() {
    this.tcpClient.stop();
    this.udpClient.stop();
  }

  openPort(local: number, remote: number, authToken?: string, protocol: Protocol = 'both') {
    if (protocol === 'tcp' || protocol === 'both') {
      this.tcpClient.openPort(local, remote, authToken);
    }

    if (protocol === 'udp' || protocol === 'both') {
      this.udpClient.openPort(local, remote, authToken);
    }
  }

  closePort(local: number, protocol: Protocol = 'both') {
    if (protocol === 'tcp' || protocol === 'both') {
      this.tcpClient.closePort(local);
    }

    if (protocol === 'udp' || protocol === 'both') {
      this.udpClient.closePort(local);
    }
  }
}
