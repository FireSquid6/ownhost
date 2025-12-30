# BRP - Bun Reverse Proxy

A high-performance reverse proxy server built with Bun that allows you to expose local services through a remote server.

## Overview

BRP operates in two modes:

- **Server Mode**: Accepts connections from clients and forwards traffic to them
- **Client Mode**: Connects to a server and exposes local services through it

## Installation

```bash
bun install
```

## Usage

### Server Mode

Start the server with a control port and a list of allowed ports that clients can request:

```bash
bun server/main.ts <control-port> <allowed-port-1> [allowed-port-2] ...
```

Example:
```bash
bun server/main.ts 8000 3000 3001 3002
```

This starts a server where:
- Clients connect on port 8000 (control port)
- Clients can request ports 3000, 3001, or 3002 for their services

### Client Mode

Connect to a server and expose local services:

```bash
bun client/main.ts <server-host> <server-port> <remote-port>:<local-port> [...]
```

Example:
```bash
bun client/main.ts example.com 8000 3000:8080 3001:8081
```

This connects to the server at `example.com:8000` and:
- Exposes local port 8080 through remote port 3000
- Exposes local port 8081 through remote port 3001

## How It Works

1. The server listens on a control port for client connections
2. Clients connect and register which ports they want to expose
3. The server allocates requested ports (if available and in the allowed list)
4. When traffic arrives at an allocated port, it's forwarded to the client
5. The client forwards the traffic to the local service and sends responses back

## Example Scenario

You have a web application running on `localhost:8080` and want to expose it publicly:

1. Start the server on a public machine:
   ```bash
   bun server/main.ts 8000 3000
   ```

2. Start the client on your local machine:
   ```bash
   bun client/main.ts public-server.com 8000 3000:8080
   ```

3. Your local application is now accessible at `public-server.com:3000`

## Project Structure

```
brp/
├── server/         # Server mode implementation
│   ├── index.ts    # Server class
│   └── main.ts     # Server entrypoint
├── client/         # Client mode implementation
│   ├── index.ts    # Client class
│   └── main.ts     # Client entrypoint
└── shared/         # Shared code
    └── protocol.ts # Communication protocol
```

This project was created using Bun. [Bun](https://bun.com) is a fast all-in-one JavaScript runtime.
