import { ReverseProxyServer } from "./index";

// Parse command line arguments
const args = process.argv.slice(2);
const options = {
  proxyPort: 8080,
  controlPort: 8081,
};

for (let i = 0; i < args.length; i++) {
  if (args[i] === "--proxyPort" || args[i] === "-p") {
    options.proxyPort = parseInt(args[i + 1]);
    i++;
  } else if (args[i] === "--controlPort" || args[i] === "-c") {
    options.controlPort = parseInt(args[i + 1]);
    i++;
  }
}

console.log("Starting server with options:", options);
const server = new ReverseProxyServer(options);
server.start();
