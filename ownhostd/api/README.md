# OwnHost API

HTTP API for managing game servers.

## Endpoints

### Create Server
**POST** `/servers/create`

Create a new server from a template.

Request body:
```json
{
  "name": "my-server",
  "template": "minecraft"
}
```

Response (201):
```json
{
  "message": "Server created successfully"
}
```

### Start Server
**POST** `/servers/start?name=<server-name>`

Start a server.

Response (200):
```json
{
  "message": "Server started successfully"
}
```

### Delete Server
**DELETE** `/servers/delete?name=<server-name>`

Stop and delete a server.

Response (200):
```json
{
  "message": "Server deleted successfully"
}
```

### List All Servers
**GET** `/servers`

List all existing servers.

Response (200):
```json
{
  "servers": ["server1", "server2"]
}
```

### List Running Servers
**GET** `/servers/running`

List only running servers.

Response (200):
```json
{
  "servers": ["server1"]
}
```

### Send Command to Server
**POST** `/servers/command?name=<server-name>`

Send a command to a running server's stdin.

Request body:
```json
{
  "command": "say Hello World"
}
```

Response (200):
```json
{
  "message": "Command sent successfully"
}
```

## Error Responses

All endpoints return error responses in the format:
```json
{
  "error": "error message"
}
```

## Usage Example

```go
package main

import (
	"log"

	"github.com/docker/docker/client"
	"github.com/firesquid6/ownhost/ownhostd/api"
	servermanager "github.com/firesquid6/ownhost/ownhostd/server-manager"
)

func main() {
	dockerClient, err := client.NewClientWithOpts(client.FromEnv, client.WithAPIVersionNegotiation())
	if err != nil {
		log.Fatal(err)
	}
	defer dockerClient.Close()

	sm, err := servermanager.NewServerManager("/var/ownhost", dockerClient)
	if err != nil {
		log.Fatal(err)
	}

	server := api.NewServer(sm, 8080)
	log.Fatal(server.Start())
}
```
