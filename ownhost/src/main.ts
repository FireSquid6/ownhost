import { Command } from "@commander-js/extra-typings";
import os from "os";
import path from "path";
import fs from "fs";
import { reinstallJava } from "./java";
import { BunFileSystem } from "./filesystem";
import { ServerManager } from "./manager";
import { startApp } from "./api";
import { clientCommand } from "./client-cli";
import { setupProxy } from "./proxy";
import { dir } from "console";

const defaultDirectory = path.join(os.homedir(), ".ownhost");


function toAbsolute(filepath: string) {
  return path.isAbsolute(filepath) ? filepath : path.resolve(filepath);
}

const javaCommand = new Command()
  .name("reinstall-java")
  .description("Installs the java versions needed for minecraft.")
  .option("--javaDir <directory>", "The java directory to use")
  .action(async ({ javaDir }) => {
    if (javaDir === undefined) {
      console.error("You must specify a directory. If you usually use ~/.ownhost, run this command with ~/.ownhost/java");
      process.exit(1);
    }

    fs.mkdirSync(javaDir, { recursive: true });

    const absolutePath = toAbsolute(javaDir);
    console.log("Installing... (this might take a while!)");
    const [_, err] = await reinstallJava(absolutePath);

    if (err !== null) {
      console.error(err);
      process.exit(1);
    }
    console.log(`Java installed to ${javaDir}`);
  })

const serverCommand = new Command()
  .name("serve")
  .description("Serves ownhost using the provided directory on the given port")
  .option("-p, --port [port]", "The port to host the api on", "9009")
  .option("--proxy [proxyAddress]", "The address:port to forward to")
  .option("-d, --directory <directory>", "The directory to use")
  .action(async ({ port: portString, directory, proxy }) => {
    if (!directory) {
      directory = defaultDirectory;
    }

    if (typeof portString !== "string") {
      console.error("Port must be specified");
      process.exit(1);
    }

    if (typeof proxy === "string") {
      const [address, proxyPortString] = proxy.split(":");

      if (address === undefined || proxyPortString === undefined) {
        console.error("Incorrect proxy format");
        process.exit(1);

      }

      const proxyPort = parseInt(proxyPortString);

      if (isNaN(proxyPort)) {
        console.error("Incorrect proxy format");
        process.exit(1);
      }

      await setupProxy(address, proxyPort);
    }

    let port = parseInt(portString);
    if (isNaN(port)) {
      console.error("Port must be a valid number");
      process.exit(1);
    }


    fs.mkdirSync(directory, { recursive: true });
    if (!fs.existsSync(path.join(directory, "java"))) {
      console.log("No java installation detected. Reinstalling (this might take a while!)");
      const absoluteJavaPath = toAbsolute(path.join(directory, "java"));
      const [_, javaErr] = await reinstallJava(absoluteJavaPath);

      if (javaErr) {
        console.error(`Error installing java: ${javaErr}`);
        process.exit(1);
      }
    }

    const absoluteDirectory = toAbsolute(directory);

    const filesystem = new BunFileSystem();
    const scoped = filesystem.subsystem(absoluteDirectory);
    const manager = new ServerManager(scoped);

    const [, runtimesErr] = await manager.runtimes.initializeRuntimes();
    if (runtimesErr) {
      console.error(`Error initializing runtimes: ${runtimesErr}`);
      process.exit(1);
    }

    startApp(manager, port);
  })

const mainCommand = new Command()
  .action((_, cmd) => {
    cmd.help();
  });
  

mainCommand.addCommand(javaCommand);
mainCommand.addCommand(clientCommand);
mainCommand.addCommand(serverCommand)
mainCommand.parse();

