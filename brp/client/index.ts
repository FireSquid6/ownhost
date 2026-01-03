import { TCPReverseProxyClient } from "./old-tcp";
import { UDPReverseProxyClient } from "./udp";

interface ProxyOptions {
  localPort: number;
  remoteAddress: string;
  remotePort: number;
}

interface ReverseProxyClientOptions {
  tcp?: ProxyOptions;
  udp?: ProxyOptions;
}

export class ReverseProxyClient {
  private tcpClient: TCPReverseProxyClient | null = null;
  private udpClient: UDPReverseProxyClient | null = null;

  constructor(private options: ReverseProxyClientOptions) {
    if (options.tcp) {
      this.tcpClient = new TCPReverseProxyClient(options.tcp);
    }
    if (options.udp) {
      this.udpClient = new UDPReverseProxyClient(options.udp);
    }

    if (!options.tcp && !options.udp) {
      throw new Error("At least one of TCP or UDP must be configured");
    }
  }

  async start() {
    const promises: Promise<void>[] = [];

    if (this.tcpClient) {
      promises.push(this.tcpClient.start());
    }

    if (this.udpClient) {
      promises.push(this.udpClient.start());
    }

    await Promise.all(promises);

    console.log(`\nReverse Proxy Client started`);
    if (this.options.tcp) {
      console.log(`  TCP Local: ${this.options.tcp.localPort} -> Remote: ${this.options.tcp.remoteAddress}:${this.options.tcp.remotePort}`);
    }
    if (this.options.udp) {
      console.log(`  UDP Local: ${this.options.udp.localPort} -> Remote: ${this.options.udp.remoteAddress}:${this.options.udp.remotePort}`);
    }
  }

  stop() {
    this.tcpClient?.stop();
    this.udpClient?.stop();
  }
}

export { TCPReverseProxyClient } from "./old-tcp";
export { UDPReverseProxyClient } from "./udp";
