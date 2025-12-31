import { ReverseProxyServer } from "./index";
import { Logger } from "../shared/logger";

const logger = new Logger("[MAIN] ");

function printUsage() {
  logger.log("Usage: bun server/main.ts <control-port> <allowed-port-1> [allowed-port-2] ...");
  logger.log("");
  logger.log("Example: bun server/main.ts 8000 3000 3001 3002");
  logger.log("  - Control port: 8000 (clients connect here)");
  logger.log("  - Allowed ports: 3000, 3001, 3002 (can be allocated to clients)");
}

const args = process.argv.slice(2);

if (args.length < 2) {
  logger.error("Error: Not enough arguments");
  logger.error("");
  printUsage();
  process.exit(1);
}

const controlPort = parseInt(args[0]!, 10);
if (isNaN(controlPort) || controlPort < 1 || controlPort > 65535) {
  logger.error(`Error: Invalid control port: ${args[0]!}`);
  process.exit(1);
}

const allowedPorts: number[] = [];
for (let i = 1; i < args.length; i++) {
  const arg = args[i]!;
  const port = parseInt(arg, 10);
  if (isNaN(port) || port < 1 || port > 65535) {
    logger.error(`Error: Invalid port: ${arg}`);
    process.exit(1);
  }
  allowedPorts.push(port);
}

const server = new ReverseProxyServer(controlPort, allowedPorts);
server.start();

process.on("SIGINT", () => {
  logger.log("\nShutting down server...");
  process.exit(0);
});

process.on("SIGTERM", () => {
  logger.log("\nShutting down server...");
  process.exit(0);
});
