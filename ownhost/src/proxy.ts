import { UnifiedReverseProxyClient } from "brp/client";


// for now, this just opens up port 25565
export async function setupProxy(address: string, port: number) {
  const proxy = new UnifiedReverseProxyClient({
    remoteAddress: address,
    remotePort: port,
  });

  await proxy.start();

  proxy.openPort(25565, 20100);
}
