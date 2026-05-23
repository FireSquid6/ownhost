import { UnifiedReverseProxyClient, type Protocol } from "./index";
import { Command } from "@commander-js/extra-typings";

const command = new Command()
  .option("--remoteAddress <address>", "The remote address to connect to")
  .option("--remotePort <port>", "The remote port to connect to")
  .option("--forward <forwardedPorts>", "The list of forwarded ports in the format <local>:<remote>:<protocol>,... (protocol: tcp|udp|both, default: both)")
  .option("--authToken <token>", "Auth token required by the server")
  .action(async ({ remoteAddress, remotePort, forward, authToken }) => {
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

    interface ForwardedPort {
      local: number;
      remote: number;
      protocol: Protocol;
    }

    const forwardedPorts: ForwardedPort[] = [];
    const entries = forward.split(",");

    for (const entry of entries) {
      const parts = entry.trim().split(":");
      if (parts.length < 2 || parts.length > 3) {
        console.error(`Invalid port forwarding entry: ${entry}. Use format: <local>:<remote>:<protocol>`);
        process.exit(1);
      }

      const local = parseInt(parts[0]!);
      const remote = parseInt(parts[1]!);
      const protocol = (parts[2] || "both") as Protocol;

      if (isNaN(local) || isNaN(remote)) {
        console.error(`Port forwarding entry must contain valid numbers: ${entry}`);
        process.exit(1);
      }

      if (protocol !== "tcp" && protocol !== "udp" && protocol !== "both") {
        console.error(`Invalid protocol: ${protocol}. Must be tcp, udp, or both`);
        process.exit(1);
      }

      forwardedPorts.push({ local, remote, protocol });
    }

    const client = new UnifiedReverseProxyClient({
      remoteAddress,
      remotePort: remotePortNumber,
    });

    console.log(`Connecting to ${remoteAddress}:${remotePortNumber}...`);
    await client.start();
    console.log("Connected successfully");

    for (const { local, remote, protocol } of forwardedPorts) {
      console.log(`Forwarding ${local} -> ${remote} (${protocol})`);
      client.openPort(local, remote, authToken, protocol);
    }

    console.log("All ports forwarded. Press Ctrl+C to stop.");

    process.on("SIGINT", () => {
      console.log("\nShutting down client...");
      client.stop();
      process.exit(0);
    });
  });

command.parse();
