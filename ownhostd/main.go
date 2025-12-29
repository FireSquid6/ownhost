package main

import (
	"log"

	"github.com/docker/docker/client"
)

func main() {
	cli, err := client.NewClientWithOpts(client.FromEnv, client.WithAPIVersionNegotiation())
	if err != nil {
		log.Fatalf("Failed to create Docker client: %v", err)
	}


	// Docker client is now initialized and ready to use
	log.Println("Docker client initialized successfully")
}
