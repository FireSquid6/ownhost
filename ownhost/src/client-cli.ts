import { Command } from "@commander-js/extra-typings";
import { CovenantClient } from "@covenant-rpc/client";
import { httpClientToServer, httpClientToSidekick } from "@covenant-rpc/client/interfaces/http";
import { covenant } from "./covenant";

function getClient(url: string) {
  return new CovenantClient(covenant, {
    serverConnection: httpClientToServer(`${url}/api/covenant`, {}),
    sidekickConnection: httpClientToSidekick(`${url}/socket`),
  });
}

export const clientCommand = new Command()
  .name("client")
  .description("Client CLI for interacting with the ownhost server")
  .option("-u, --url <url>", "The URL of the ownhost server", "http://localhost:9009")
  .action(() => {
    clientCommand.help();
  });

// List all servers
clientCommand
  .command("list")
  .alias("servers")
  .description("List all servers")
  .action(async (_, cmd) => {
    const url = clientCommand.opts().url;
    const client = getClient(url);

    try {
      const result = await client.query("getServers", null);

      if (result.success) {
        console.log("Servers:");
        if (result.data.servers.length === 0) {
          console.log("  (no servers)");
        } else {
          result.data.servers.forEach((server) => {
            console.log(`  - ${server}`);
          });
        }
      } else {
        console.error(`Failed to fetch servers: ${result.error.message}`);
        process.exit(1);
      }
    } catch (error) {
      console.error(`Error: ${error}`);
      process.exit(1);
    }
    client.disconnect();
  });

clientCommand
  .command("status")
  .description("Get the status of a server")
  .argument("<name>", "The name of the server")
  .action(async (name, _) => {
    const url = clientCommand.opts().url;
    const client = getClient(url);

    const result = await client.query("getServerStatus", {
      name: name,
    });

    if (result.success) {
      const { status, localPort, proxies } = result.data;
      console.log(`Server ${name} is ${status}`);
      console.log(`  Local port: ${localPort}`);
      if (proxies.length > 0) {
        console.log(`  Forwarded ports:`);
        for (const proxy of proxies) {
          console.log(`    ${proxy.remoteAddress}:${proxy.remotePort} -> localhost:${proxy.localPort}`);
        }
      }
    } else {
      console.log(`Failed to fetch status: ${result.error.code} - ${result.error.message}`);
    }

    client.disconnect();
  });

// Create a new server
clientCommand
  .command("create")
  .description("Create a new server from a runtime")
  .argument("<name>", "Name of the new server")
  .argument("<runtime>", "Name of the runtime to use")
  .action(async (name, runtime, _, cmd) => {
    const url = clientCommand.opts().url;
    const client = getClient(url);

    try {
      console.log(`Creating server "${name}" with runtime "${runtime}"...`);
      const result = await client.mutate("createServer", { name, runtime });

      if (result.success) {
        console.log(`Server "${name}" created successfully`);
      } else {
        console.error(`Failed to create server: ${result.error.message}`);
        process.exit(1);
      }
    } catch (error) {
      console.error(`Error: ${error}`);
      process.exit(1);
    }
    client.disconnect();
  });

// Delete a server
clientCommand
  .command("delete")
  .alias("rm")
  .description("Delete a server")
  .argument("<name>", "Name of the server to delete")
  .option("-f, --force", "Skip confirmation prompt")
  .action(async (name, options, cmd) => {
    const url = clientCommand.opts().url;
    const client = getClient(url);

    if (!options.force) {
      console.log(`WARNING: This will permanently delete server "${name}" and all its data.`);
      console.log("Use --force to skip this confirmation.");
      console.error("Deletion cancelled. Use --force to confirm.");
      process.exit(1);
    }

    try {
      console.log(`Deleting server "${name}"...`);
      const result = await client.mutate("deleteServer", { name });

      if (result.success) {
        console.log(`Server "${name}" deleted successfully`);
      } else {
        console.error(`Failed to delete server: ${result.error.message}`);
        process.exit(1);
      }
    } catch (error) {
      console.error(`Error: ${error}`);
      process.exit(1);
    }
    client.disconnect();
  });

// List available runtimes
clientCommand
  .command("runtimes")
  .description("List available server runtimes")
  .action(async (_, cmd) => {
    const url = clientCommand.opts().url;
    const client = getClient(url);

    try {
      const result = await client.query("getRuntimes", null);

      if (result.success) {
        console.log("Available runtimes:");
        if (result.data.runtimes.length === 0) {
          console.log("  (no runtimes)");
        } else {
          result.data.runtimes.forEach((runtime) => {
            console.log(`  - ${runtime}`);
          });
        }
      } else {
        console.error(`Failed to fetch runtimes: ${result.error.message}`);
        process.exit(1);
      }
    } catch (error) {
      console.error(`Error: ${error}`);
      process.exit(1);
    }
    client.disconnect();
  });

// Start a server
clientCommand
  .command("start")
  .description("Start a server")
  .argument("<name>", "Name of the server to start")
  .action(async (name, _, cmd) => {
    const url = clientCommand.opts().url;
    const client = getClient(url);

    try {
      const result = await client.mutate("startServer", { name });

      if (result.success) {
        console.log(`Server "${name}" started successfully`);
      } else {
        console.error(`Failed to start server: ${result.error.message}`);
        process.exit(1);
      }
    } catch (error) {
      console.error(`Error: ${error}`);
      process.exit(1);
    }
    client.disconnect();
  });

// Stop a server
clientCommand
  .command("stop")
  .description("Stop a server")
  .argument("<name>", "Name of the server to stop")
  .action(async (name, _, cmd) => {
    const url = clientCommand.opts().url;
    const client = getClient(url);

    try {
      const result = await client.mutate("stopServer", { name });

      if (result.success) {
        console.log(`Server "${name}" stopped successfully`);
      } else {
        console.error(`Failed to stop server: ${result.error.message}`);
        process.exit(1);
      }
    } catch (error) {
      console.error(`Error: ${error}`);
      process.exit(1);
    }
    client.disconnect();
  });

// Restart a server
clientCommand
  .command("restart")
  .description("Restart a server")
  .argument("<name>", "Name of the server to restart")
  .action(async (name, _, cmd) => {
    const url = clientCommand.opts().url;
    const client = getClient(url);

    try {
      console.log(`Restarting server "${name}"...`);
      const result = await client.mutate("restartServer", { name });

      if (result.success) {
        console.log(`Server "${name}" restarted successfully`);
      } else {
        console.error(`Failed to restart server: ${result.error.message}`);
        process.exit(1);
      }
    } catch (error) {
      console.error(`Error: ${error}`);
      process.exit(1);
    }
    client.disconnect();
  });

// Send a command to a server
clientCommand
  .command("command")
  .description("Send a command to a server")
  .argument("<name>", "Name of the server")
  .argument("<command...>", "Command to send (everything after the server name)")
  .action(async (name, commandParts, _, cmd) => {
    const url = clientCommand.opts().url;
    const client = getClient(url);
    const command = commandParts.join(" ");

    try {
      const result = await client.mutate("sendCommand", { name, command });

      if (result.success) {
        console.log(`Command sent to "${name}": ${command}`);
      } else {
        console.error(`Failed to send command: ${result.error.message}`);
        process.exit(1);
      }
    } catch (error) {
      console.error(`Error: ${error}`);
      process.exit(1);
    }
    client.disconnect();
  });

// Get logs from a server
clientCommand
  .command("logs")
  .description("Get recent logs from a server")
  .argument("<name>", "Name of the server")
  .option("-n, --lines <number>", "Number of lines to retrieve", "100")
  .action(async (name, options, cmd) => {
    const url = clientCommand.opts().url;
    const client = getClient(url);

    try {
      const result = await client.query("getLogs", {
        name,
        lines: parseInt(options.lines, 10),
      });

      if (result.success) {
        if (result.data.logs.length === 0) {
          console.log("(no logs)");
        } else {
          result.data.logs.forEach((log) => {
            console.log(log);
          });
        }
      } else {
        console.error(`Failed to get logs: ${result.error.message}`);
        process.exit(1);
      }
    } catch (error) {
      console.error(`Error: ${error}`);
      process.exit(1);
    }
    client.disconnect();
  });

// Stream logs from a server
clientCommand
  .command("stream")
  .description("Stream logs from a server in real-time")
  .argument("<name>", "Name of the server")
  .action(async (name, _, cmd) => {
    const url = clientCommand.opts().url;
    const client = getClient(url);

    console.log(`Streaming logs from "${name}" (press Ctrl+C to stop)...`);

    try {
      const connectResult = await client.connect(
        "serverLogs",
        { serverName: name },
        {}
      );

      if (!connectResult.success) {
        console.error(`Failed to connect: ${connectResult.error.message}`);
        process.exit(1);
      }

      const token = connectResult.token;

      const unsub = await client.subscribe(
        "serverLogs",
        { serverName: name },
        token,
        (msg) => {
          console.log(msg.log);
        }
      );

      await new Promise<never>((_, reject) => {
        process.on("SIGINT", () => {
          unsub();
          reject(new Error("SIGINT"));
        });
      });
    } catch (error) {
      if (error instanceof Error && error.message === "SIGINT") {
        console.log("\nStream closed");
      } else {
        console.error(`Error: ${error}`);
        process.exit(1);
      }
    }
    client.disconnect();
  });
