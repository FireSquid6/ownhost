import { Command } from "@commander-js/extra-typings";
import { app } from "./api";


// TODO - better logging for the api system

const mainCommand = new Command()
  .name("proxyctrl")
  .option("-p, --port [port]")
  .action((options) => {
    if (!options.port) {
      options.port = "7686";
    }
    if (typeof options.port !== "string") {
      console.error("You must provide a port");
      process.exit(1);
    }

    const port = parseInt(options.port);

    if (isNaN(port)) {
      console.error("The port must be a valid number");
      process.exit(1);
    }

    app.listen(port, () => {
      console.log(`Proxyctrl started on port ${port}`);
    });
  })



mainCommand.parse();

