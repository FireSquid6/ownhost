import { TCPReverseProxyClient } from "./tcp";
import { Command } from "@commander-js/extra-typings";



const command = new Command()
  .option("--remoteAddress <address>", "The remote address to connect to")
  .option("--remotePort <port>", "The remote port to connect to")
  .option("--forward <forwardedPorts>", "The list of forwarded ports in the schema <remote>:<local>,...")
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

    const forwardedPorst = new Map();
    const split = forward.split("\n");

    for (const s of split) {
      const ports = s.split(":");
      if (ports.length !== 2) {
        console.error()
      }
    }


  })


command.parse();
