import { TCPReverseProxyServer } from "./old-tcp";
import { UDPReverseProxyServer } from "./udp";

interface ProxyOptions {
  proxyPort: number;
  controlPort: number;
}

interface ReverseProxyServerOptions {
  tcp?: ProxyOptions;
  udp?: ProxyOptions;
}

export class ReverseProxyServer {
  private tcpServer: TCPReverseProxyServer | null = null;
  private udpServer: UDPReverseProxyServer | null = null;

  constructor(private options: ReverseProxyServerOptions) {
    if (options.tcp) {
      this.tcpServer = new TCPReverseProxyServer(options.tcp);
    }
    if (options.udp) {
      this.udpServer = new UDPReverseProxyServer(options.udp);
    }

    if (!options.tcp && !options.udp) {
      throw new Error("At least one of TCP or UDP must be configured");
    }
  }

  async start() {
    const promises: Promise<void>[] = [];

    if (this.tcpServer) {
      this.tcpServer.start();
    }

    if (this.udpServer) {
      promises.push(this.udpServer.start());
    }

    await Promise.all(promises);

    console.log(`\nReverse Proxy Server started`);
    if (this.options.tcp) {
      console.log(`  TCP Proxy: ${this.options.tcp.proxyPort} -> Control: ${this.options.tcp.controlPort}`);
    }
    if (this.options.udp) {
      console.log(`  UDP Proxy: ${this.options.udp.proxyPort} -> Control: ${this.options.udp.controlPort}`);
    }
  }

  stop() {
    this.tcpServer?.stop();
    this.udpServer?.stop();
  }
}

export { TCPReverseProxyServer } from "./old-tcp";
export { UDPReverseProxyServer } from "./udp";
