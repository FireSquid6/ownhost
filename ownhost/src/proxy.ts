import { UnifiedReverseProxyClient } from "brp/client";
import { dns } from "bun";
import { err, success, type AsyncEmptyFallible } from "./fallible";


// for now, this just opens up port 25565
export async function setupProxy(address: string, port: number) {
  const proxy = new UnifiedReverseProxyClient({
    remoteAddress: address,
    remotePort: port,
  });

  await proxy.start();

  proxy.openPort(25565, 20100);
}


export class ProxyManager {
  private proxyMap: Map<string, UnifiedReverseProxyClient> = new Map();
  private portOwners: Map<number, string> = new Map();
  private authToken: string | undefined

  constructor(authenticationToken?: string) {
    this.authToken = authenticationToken;
  }

  async open(localPort: number, remoteAddress: string, remoteControlPort: number, remotePort: number): AsyncEmptyFallible {
    const lookupResult = await dns.lookup(remoteAddress);

    if (lookupResult.length === 0) {
      return err("Remote address did not resolve when opening local port");
    }

    const ip = lookupResult[0]?.address!;

    if (this.proxyMap.has(ip)) {
      const proxy = this.proxyMap.get(ip)!;
      proxy.openPort(localPort, remotePort, this.authToken);
    } else {
      const proxy = new UnifiedReverseProxyClient({
        remoteAddress: ip,
        remotePort: remoteControlPort,
      });

      proxy.openPort(localPort, remotePort, this.authToken);
      this.proxyMap.set(ip, proxy);
    }
    
    this.portOwners.set(localPort, remoteAddress);
    return success();
  }

  close(localPort: number) {
    const ip = this.portOwners.get(localPort)!;
    const proxy = this.proxyMap.get(ip)!;
    proxy.closePort(localPort);
  }
}
