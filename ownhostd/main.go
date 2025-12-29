package main

import (
	"log"
	"os"
	"strconv"

	"github.com/docker/docker/client"
	"github.com/firesquid6/ownhost/ownhostd/api"
	servermanager "github.com/firesquid6/ownhost/ownhostd/server-manager"
)

func main() {
	baseDir := os.Getenv("OWNHOST_BASE_DIR")
	if baseDir == "" {
		baseDir = "./ownhost-data"
	}

	port := 8080
	if portEnv := os.Getenv("OWNHOST_PORT"); portEnv != "" {
		if p, err := strconv.Atoi(portEnv); err == nil {
			port = p
		}
	}

	dockerClient, err := client.NewClientWithOpts(client.FromEnv, client.WithAPIVersionNegotiation())
	if err != nil {
		log.Fatalf("Failed to create Docker client: %v", err)
	}
	defer dockerClient.Close()

	log.Println("Docker client initialized successfully")

	sm, err := servermanager.NewServerManager(baseDir, dockerClient)
	if err != nil {
		log.Fatalf("Failed to create server manager: %v", err)
	}

	log.Printf("Server manager initialized with base directory: %s", baseDir)

	server := api.NewServer(sm, port)
	log.Fatal(server.Start())
}
