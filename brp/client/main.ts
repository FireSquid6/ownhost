import { ReverseProxyClient } from "./index";
import { Logger } from "../shared/logger";

const logger = new Logger("[MAIN] ");

function printUsage() {
  logger.log("Usage: bun client/main.ts <server-host> <server-port> <remote-port>:<local-port> [...]");
  logger.log("");
  logger.log("Example: bun client/main.ts example.com 8000 3000:8080 3001:8081");
  logger.log("  - Server: example.com:8000");
  logger.log("  - Port mappings:");
  logger.log("    - Remote port 3000 -> Local port 8080");
  logger.log("    - Remote port 3001 -> Local port 8081");
}

const args = process.argv.slice(2);

if (args.length < 3) {
  logger.error("Error: Not enough arguments");
  logger.error("");
  printUsage();
  process.exit(1);
}

const serverHost = args[0]!;
const serverPort = parseInt(args[1]!, 10);

if (isNaN(serverPort) || serverPort < 1 || serverPort > 65535) {
  logger.error(`Error: Invalid server port: ${args[1]!}`);
  process.exit(1);
}

const portMappings = [];

for (let i = 2; i < args.length; i++) {
  const arg = args[i]!;
  const parts = arg.split(":");
  if (parts.length !== 2) {
    logger.error(`Error: Invalid port mapping format: ${arg}`);
    logger.error("Expected format: <remote-port>:<local-port>");
    process.exit(1);
  }

  const remotePort = parseInt(parts[0]!, 10);
  const localPort = parseInt(parts[1]!, 10);

  if (isNaN(remotePort) || remotePort < 1 || remotePort > 65535) {
    logger.error(`Error: Invalid remote port: ${parts[0]!}`);
    process.exit(1);
  }

  if (isNaN(localPort) || localPort < 1 || localPort > 65535) {
    logger.error(`Error: Invalid local port: ${parts[1]!}`);
    process.exit(1);
  }

  portMappings.push({ remotePort, localPort });
}

const client = new ReverseProxyClient(serverHost, serverPort, portMappings);
client.start();

process.on("SIGINT", () => {
  logger.log("\nShutting down client...");
  client.stop();
  process.exit(0);
});

process.on("SIGTERM", () => {
  logger.log("\nShutting down client...");
  client.stop();
  process.exit(0);
});
