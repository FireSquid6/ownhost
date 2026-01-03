import { TCPReverseProxyClient } from "./tcp";
import { Command } from "@commander-js/extra-typings";



const command = new Command()
  .option("--remoteAddress <address>", "The remote address to connect to")
  .option("--remotePort <port>", "The remote port to connect to")
  .option("--forward <forwardedPorts>", "The list of forwarded ports in the schema <local>:<remote>,...")
  .action(async ({ remoteAddress, remotePort, forward }) => {
    if (!remoteAddress) {
      console.error("No remote address specified");
      process.exit(1);
    }
    if (!remotePort) {
      console.error("No remote port specified");
      process.exit(1);
    }
    if (!forward) {
      console.error("No forwarded ports specified");
      process.exit(1);
    }

    const remotePortNumber = parseInt(remotePort);

    if (isNaN(remotePortNumber)) {
      console.error("Invalid remote port");
      process.exit(1);
    }

    const forwardedPorts: Map<number, number> = new Map();
    const split = forward.split("\n");

    for (const s of split) {
      const ports = s.split(":");
      if (ports.length !== 2) {
        console.error("Invalid port forwarding list");
        process.exit(1);
      }

      const local = parseInt(split[0]!);
      const remote = parseInt(split[1]!);

      if (isNaN(local) || isNaN(remote)) {
        console.error("Port forwarding list must be numbers");
        process.exit(1);
      }

      forwardedPorts.set(local, remote);

      const client = new TCPReverseProxyClient({
        remoteAddress,
        remotePort: remotePortNumber,
      });

      await client.start();

      for (const [local, remote] of forwardedPorts) {
        client.openPort(local, remote);
      }
    }
  })


command.parse();
