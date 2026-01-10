import { Command } from "@commander-js/extra-typings";
import { getTreaty } from "./treaty";

export const clientCommand = new Command()
  .name("client")
  .description("Client CLI for interacting with the ownhost server")
  .option("-u, --url <url>", "The URL of the ownhost server", "http://localhost:9009")
  .action(() => {
    console.log("Use a subcommand. Run 'client --help' for more information.");
  });

// List all servers
clientCommand
  .command("list")
  .description("List all servers")
  .action(async (_, cmd) => {
    const url = cmd.parent?.opts().url || "http://localhost:9009";
    const api = getTreaty(url);

    try {
      const response = await api.servers.get();

      if (response.data) {
        console.log("Servers:");
        if (response.data.servers.length === 0) {
          console.log("  (no servers)");
        } else {
          response.data.servers.forEach((server) => {
            console.log(`  - ${server}`);
          });
        }
      } else {
        console.error("Failed to fetch servers");
        process.exit(1);
      }
    } catch (error) {
      console.error(`Error: ${error}`);
      process.exit(1);
    }
  });

// Start a server
clientCommand
  .command("start")
  .description("Start a server")
  .argument("<name>", "Name of the server to start")
  .action(async (name, _, cmd) => {
    const url = cmd.parent?.parent?.opts().url || "http://localhost:9009";
    const api = getTreaty(url);

    try {
      const response = await api.servers({ name }).start.post();

      if (response.data?.success) {
        console.log(`Server "${name}" started successfully`);
      } else {
        console.error(`Failed to start server: ${response.data?.error}`);
        process.exit(1);
      }
    } catch (error) {
      console.error(`Error: ${error}`);
      process.exit(1);
    }
  });

// Stop a server
clientCommand
  .command("stop")
  .description("Stop a server")
  .argument("<name>", "Name of the server to stop")
  .action(async (name, _, cmd) => {
    const url = cmd.parent?.parent?.opts().url || "http://localhost:9009";
    const api = getTreaty(url);

    try {
      const response = await api.servers({ name }).stop.post();

      if (response.data?.success) {
        console.log(`Server "${name}" stopped successfully`);
      } else {
        console.error(`Failed to stop server: ${response.data?.error}`);
        process.exit(1);
      }
    } catch (error) {
      console.error(`Error: ${error}`);
      process.exit(1);
    }
  });

// Restart a server
clientCommand
  .command("restart")
  .description("Restart a server")
  .argument("<name>", "Name of the server to restart")
  .action(async (name, _, cmd) => {
    const url = cmd.parent?.parent?.opts().url || "http://localhost:9009";
    const api = getTreaty(url);

    try {
      console.log(`Restarting server "${name}"...`);
      const response = await api.servers({ name }).restart.post();

      if (response.data?.success) {
        console.log(`Server "${name}" restarted successfully`);
      } else {
        console.error(`Failed to restart server: ${response.data?.error}`);
        process.exit(1);
      }
    } catch (error) {
      console.error(`Error: ${error}`);
      process.exit(1);
    }
  });

// Send a command to a server
clientCommand
  .command("command")
  .description("Send a command to a server")
  .argument("<name>", "Name of the server")
  .argument("<command...>", "Command to send (everything after the server name)")
  .action(async (name, commandParts, _, cmd) => {
    const url = cmd.parent?.parent?.opts().url || "http://localhost:9009";
    const api = getTreaty(url);
    const command = commandParts.join(" ");

    try {
      const response = await api.servers({ name }).command.post({ command });

      if (response.data?.success) {
        console.log(`Command sent to "${name}": ${command}`);
      } else {
        console.error(`Failed to send command: ${response.data?.error}`);
        process.exit(1);
      }
    } catch (error) {
      console.error(`Error: ${error}`);
      process.exit(1);
    }
  });

// Get logs from a server
clientCommand
  .command("logs")
  .description("Get recent logs from a server")
  .argument("<name>", "Name of the server")
  .option("-n, --lines <number>", "Number of lines to retrieve", "100")
  .action(async (name, options, cmd) => {
    const url = cmd.parent?.opts().url || "http://localhost:9009";
    const api = getTreaty(url);

    try {
      const response = await api.servers({ name }).logs.get({
        query: { lines: options.lines },
      });

      if (response.data?.success) {
        if (response.data.logs.length === 0) {
          console.log("(no logs)");
        } else {
          response.data.logs.forEach((log) => {
            console.log(log);
          });
        }
      } else {
        console.error(`Failed to get logs: ${response.data?.error}`);
        process.exit(1);
      }
    } catch (error) {
      console.error(`Error: ${error}`);
      process.exit(1);
    }
  });

// Stream logs from a server
clientCommand
  .command("stream")
  .description("Stream logs from a server in real-time")
  .argument("<name>", "Name of the server")
  .action(async (name, _, cmd) => {
    const url = cmd.parent?.parent?.opts().url || "http://localhost:9009";

    console.log(`Streaming logs from "${name}" (press Ctrl+C to stop)...`);

    try {
      const response = await fetch(`${url}/servers/${name}/logs/stream`);

      if (!response.ok) {
        const error = await response.json();
        console.error(`Failed to stream logs: ${error.error}`);
        process.exit(1);
      }

      if (!response.body) {
        console.error("No response body");
        process.exit(1);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const text = decoder.decode(value, { stream: true });
        const lines = text.split("\n");

        for (const line of lines) {
          if (line.startsWith("data:")) {
            try {
              const data = JSON.parse(line.slice(5).trim());
              console.log(data.log);
            } catch (e) {
              // Ignore parse errors for incomplete SSE messages
            }
          }
        }
      }
    } catch (error) {
      if (error instanceof Error && error.message.includes("aborted")) {
        console.log("\nStream closed");
      } else {
        console.error(`Error: ${error}`);
        process.exit(1);
      }
    }
  });
