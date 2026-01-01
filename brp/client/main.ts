import { TCPReverseProxyClient } from "./tcp";

// Parse command line arguments
const args = process.argv.slice(2);
const options = {
  localPort: 3000,
  remoteAddress: "localhost",
  remotePort: 8081,
};

for (let i = 0; i < args.length; i++) {
  if (args[i] === "--localPort" || args[i] === "-l") {
    const value = args[i + 1];
    if (value) options.localPort = parseInt(value);
    i++;
  } else if (args[i] === "--remoteAddress" || args[i] === "-a") {
    const value = args[i + 1];
    if (value) options.remoteAddress = value;
    i++;
  } else if (args[i] === "--remotePort" || args[i] === "-r") {
    const value = args[i + 1];
    if (value) options.remotePort = parseInt(value);
    i++;
  }
}

console.log("Starting client with options:", options);
const client = new TCPReverseProxyClient(options);
await client.start();
