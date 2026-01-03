import { UnifiedReverseProxyServer } from "./index";
import { Command } from "@commander-js/extra-typings";
import { PortRange } from "../shared/portrange";

const command = new Command()
  .option("--controlPort <port>", "The control port to listen on", "8081")
  .option("--allowedPorts <range>", "The allowed port range (e.g., 8000-9000)", "8000-9000")
  .action(({ controlPort, allowedPorts }) => {
    const controlPortNumber = parseInt(controlPort);

    if (isNaN(controlPortNumber)) {
      console.error("Invalid control port");
      process.exit(1);
    }

    const [minStr, maxStr] = allowedPorts.split("-");
    const min = parseInt(minStr!);
    const max = parseInt(maxStr!);

    if (isNaN(min) || isNaN(max) || min > max) {
      console.error("Invalid port range. Use format: min-max (e.g., 8000-9000)");
      process.exit(1);
    }

    const portRange = new PortRange();
    portRange.addRange(min, max);

    console.log(`Starting unified reverse proxy server:`);
    console.log(`  Control port: ${controlPortNumber}`);
    console.log(`  Allowed ports: ${min}-${max}`);

    const server = new UnifiedReverseProxyServer({
      controlPort: controlPortNumber,
      allowedPorts: portRange,
    });

    console.log("Server started successfully");

    process.on("SIGINT", () => {
      console.log("\nShutting down server...");
      server.stop();
      process.exit(0);
    });
  });

command.parse();
