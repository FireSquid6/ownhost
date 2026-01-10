import { Command } from "@commander-js/extra-typings";
import path from "path";
import fs from "fs";
import { reinstallJava } from "./java";


function toAbsolute(filepath: string) {
  return path.isAbsolute(filepath) ? filepath : path.resolve(filepath);
}

const javaCommand = new Command()
  .name("reinstall-java")
  .option("--javaDir <directory>", "The java directory to use")
  .action(async ({ javaDir }) => {
    if (javaDir === undefined) {
      console.error("Must specify a directory (java)");
      process.exit(1);
    }

    fs.mkdirSync(javaDir, { recursive: true });

    const absolutePath = toAbsolute(javaDir);
    const [_, err] = await reinstallJava(absolutePath);

    if (err !== null) {
      console.error(err);
      process.exit(1);
    }
    console.log(`Java installed to ${javaDir}`);
  })

const mainCommand = new Command()
  .option("-p, --port [port]", "The port to host the api on", "9009")
  .option("-d, --directory <directory>", "The directory to use")
  .action(async ({ port, directory }) => {
    if (!directory) {
      console.error("Must specify a directory");
      process.exit(1);
    }

    fs.mkdirSync(directory, { recursive: true });
    if (!fs.existsSync(path.join(directory, "java"))) {
      console.log("No java installation detected. Reinstalling.");
      const absoluteJavaPath = toAbsolute(path.join(directory, "java"));
      const [_, javaErr] = await reinstallJava(absoluteJavaPath);

      if (javaErr) {
        console.error(`Error installing java: ${javaErr}`);
        process.exit(1);
      }
    }

    const serverManager = 
  })


mainCommand.addCommand(javaCommand);
mainCommand.parse();

