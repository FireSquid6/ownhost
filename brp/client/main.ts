import { ReverseProxyClient } from "./index";

// Parse command line arguments
const args = process.argv.slice(2);
const options = {
  localPort: 3000,
  remoteAddress: "localhost",
  remotePort: 8081,
};

for (let i = 0; i < args.length; i++) {
  if (args[i] === "--localPort" || args[i] === "-l") {
    options.localPort = parseInt(args[i + 1]);
    i++;
  } else if (args[i] === "--remoteAddress" || args[i] === "-a") {
    options.remoteAddress = args[i + 1];
    i++;
  } else if (args[i] === "--remotePort" || args[i] === "-r") {
    options.remotePort = parseInt(args[i + 1]);
    i++;
  }
}

console.log("Starting client with options:", options);
const client = new ReverseProxyClient(options);
await client.start();
