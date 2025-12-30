#!/usr/bin/env bun

import { Command } from "commander";
import { OwnHostClient } from "../../ownhostd/client";

const DEFAULT_API_URL = "http://localhost:9898";

// Get API URL from environment variable or use default
const apiUrl = process.env.OWNHOST_API_URL || DEFAULT_API_URL;
const client = new OwnHostClient({ baseUrl: apiUrl });

const program = new Command();

program
  .name("ownhost")
  .description("CLI for managing game servers via OwnHost API")
  .version("1.0.0")
  .option("-u, --url <url>", "API base URL", DEFAULT_API_URL);

// Override client if --url is provided
program.hook("preAction", (thisCommand) => {
  const opts = thisCommand.opts();
  if (opts.url && opts.url !== DEFAULT_API_URL) {
    Object.assign(client, new OwnHostClient({ baseUrl: opts.url }));
  }
});

/**
 * Create server command
 */
program
  .command("create")
  .description("Create a new server from a template")
  .argument("<name>", "Server name")
  .argument("<template>", "Template name (e.g., minecraft)")
  .action(async (name: string, template: string) => {
    try {
      const result = await client.createServer(name, template);
      console.log(`✓ ${result.message}`);
    } catch (error) {
      console.error(`✗ Error: ${error instanceof Error ? error.message : String(error)}`);
      process.exit(1);
    }
  });

/**
 * Start server command
 */
program
  .command("start")
  .description("Start a server")
  .argument("<name>", "Server name")
  .action(async (name: string) => {
    try {
      const result = await client.startServer(name);
      console.log(`✓ ${result.message}`);
    } catch (error) {
      console.error(`✗ Error: ${error instanceof Error ? error.message : String(error)}`);
      process.exit(1);
    }
  });

/**
 * Delete server command
 */
program
  .command("delete")
  .description("Stop and delete a server")
  .argument("<name>", "Server name")
  .action(async (name: string) => {
    try {
      const result = await client.deleteServer(name);
      console.log(`✓ ${result.message}`);
    } catch (error) {
      console.error(`✗ Error: ${error instanceof Error ? error.message : String(error)}`);
      process.exit(1);
    }
  });

/**
 * List all servers command
 */
program
  .command("list")
  .description("List all servers")
  .action(async () => {
    try {
      const servers = await client.listServers();
      if (servers.length === 0) {
        console.log("No servers found");
      } else {
        console.log("Servers:");
        for (const server of servers) {
          console.log(`  • ${server}`);
        }
      }
    } catch (error) {
      console.error(`✗ Error: ${error instanceof Error ? error.message : String(error)}`);
      process.exit(1);
    }
  });

/**
 * List running servers command
 */
program
  .command("running")
  .description("List only running servers")
  .action(async () => {
    try {
      const servers = await client.listRunningServers();
      if (servers.length === 0) {
        console.log("No running servers");
      } else {
        console.log("Running servers:");
        for (const server of servers) {
          console.log(`  • ${server}`);
        }
      }
    } catch (error) {
      console.error(`✗ Error: ${error instanceof Error ? error.message : String(error)}`);
      process.exit(1);
    }
  });

/**
 * Send command to server
 */
program
  .command("command")
  .description("Send a command to a running server")
  .argument("<name>", "Server name")
  .argument("<command...>", "Command to send")
  .action(async (name: string, commandParts: string[]) => {
    try {
      const command = commandParts.join(" ");
      const result = await client.sendCommand(name, command);
      console.log(`✓ ${result.message}`);
    } catch (error) {
      console.error(`✗ Error: ${error instanceof Error ? error.message : String(error)}`);
      process.exit(1);
    }
  });

/**
 * Stream logs from server
 */
program
  .command("logs")
  .description("Stream logs from a server")
  .argument("<name>", "Server name")
  .option("-f, --follow", "Follow log output (stream continuously)", false)
  .action(async (name: string, options: { follow: boolean }) => {
    try {
      await client.streamLogs(name, options.follow, (line) => {
        console.log(line);
      });
    } catch (error) {
      console.error(`✗ Error: ${error instanceof Error ? error.message : String(error)}`);
      process.exit(1);
    }
  });

program
  .command("stop")
  .description("Stops a server")
  .argument("<name>", "Server name")
  .action(async (name: string) => {
    try {
      const result = await client.stopServer(name);
      console.log(`✓ ${result.message}`);
    } catch (error) {
      console.error(`✗ Error: ${error instanceof Error ? error.message : String(error)}`);
      process.exit(1);
    }
  })

// Parse command line arguments
program.parse();
