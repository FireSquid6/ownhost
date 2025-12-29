# Minecraft Server Docker Container

A Docker container that runs a Java application with a built-in reverse proxy client for port forwarding.

## Features

- Configurable Java version at build time
- Bun JavaScript runtime included
- Fast reverse proxy using [frp](https://github.com/fatedier/frp)
- Runtime configuration via environment variables
- Runs both reverse proxy and your application simultaneously

## Building

Build the container with a specific Java version:

```bash
# Default Java 21
docker build -t mcserver .

# Specify Java version
docker build --build-arg JAVA_VERSION=17 -t mcserver .
```

## Configuration

All configuration is done via environment variables at runtime:

| Variable | Required | Description | Example |
|----------|----------|-------------|---------|
| `FRP_SERVER` | Yes** | FRP server address | `example.com` |
| `FRP_PORT` | Yes** | FRP server port | `7000` |
| `FRP_TOKEN` | No | Authentication token | `your_token_here` |
| `PORTS` | Yes** | Space-separated port mappings | `25565:25565 8080:8080` |
| `DISABLE_FRP` | No | Disable FRP client (set to `true` or `1`) | `true` |
| `COMMAND` | Yes* | Command to execute | `java -Xmx2G -jar server.jar nogui` |

*Can be provided as environment variable or as arguments to the container
**Required only if `DISABLE_FRP` is not set

## Running

### Using environment variables:

```bash
docker run \
  -e FRP_SERVER="example.com" \
  -e FRP_PORT="7000" \
  -e FRP_TOKEN="your_token" \
  -e PORTS="25565:25565" \
  -e COMMAND="java -Xmx2G -Xms2G -jar server.jar nogui" \
  -v /path/to/your/app:/program \
  mcserver
```

### Using command arguments:

```bash
docker run \
  -e FRP_SERVER="example.com" \
  -e FRP_PORT="7000" \
  -e PORTS="25565:25565" \
  -v /path/to/your/app:/program \
  mcserver \
  java -Xmx2G -Xms2G -jar server.jar nogui
```

### Using docker-compose:

```yaml
services:
  mcserver:
    image: mcserver
    environment:
      FRP_SERVER: "example.com"
      FRP_PORT: "7000"
      FRP_TOKEN: "your_token"
      PORTS: "25565:25565"
      COMMAND: "java -Xmx2G -Xms2G -jar server.jar nogui"
    volumes:
      - ./app:/program
```

### Running without FRP (local development):

```bash
docker run \
  -e DISABLE_FRP="true" \
  -e COMMAND="java -Xmx2G -Xms2G -jar server.jar nogui" \
  -v /path/to/your/app:/program \
  -p 25565:25565 \
  mcserver
```

## How It Works

1. The container reads configuration from environment variables
2. Generates an frpc configuration file based on the settings
3. Starts the frp client to forward specified ports
4. Starts your application command
5. Both processes run simultaneously
6. If either process exits, both are terminated gracefully
