import { TCPReverseProxyServer } from "./tcp";

// Parse command line arguments
const args = process.argv.slice(2);
const options = {
  proxyPort: 8080,
  controlPort: 8081,
};

for (let i = 0; i < args.length; i++) {
  if (args[i] === "--proxyPort" || args[i] === "-p") {
    const value = args[i + 1];
    if (value) options.proxyPort = parseInt(value);
    i++;
  } else if (args[i] === "--controlPort" || args[i] === "-c") {
    const value = args[i + 1];
    if (value) options.controlPort = parseInt(value);
    i++;
  }
}

// console.log("Starting server with options:", options);
// const server = new TCPReverseProxyServer(options);
// server.start();
