package api

import (
	"fmt"
	"log"
	"net/http"

	servermanager "github.com/firesquid6/ownhost/ownhostd/server-manager"
)

type Server struct {
	api  *API
	port int
}

func NewServer(sm *servermanager.ServerManager, port int) *Server {
	return &Server{
		api:  NewAPI(sm),
		port: port,
	}
}

func (s *Server) Start() error {
	mux := http.NewServeMux()

	mux.HandleFunc("/servers", s.api.HandleListAll)
	mux.HandleFunc("/servers/running", s.api.HandleListRunning)
	mux.HandleFunc("/servers/create", s.api.HandleCreateServer)
	mux.HandleFunc("/servers/start", s.api.HandleStartServer)
	mux.HandleFunc("/servers/stop", s.api.HandleStopServer)
	mux.HandleFunc("/servers/restart", s.api.HandleRestartServer)
	mux.HandleFunc("/servers/delete", s.api.HandleDeleteServer)
	mux.HandleFunc("/servers/command", s.api.HandleSendCommand)
	mux.HandleFunc("/servers/logs", s.api.HandleStreamLogs)

	// Wrap with logging middleware
	handler := LoggingMiddleware(mux)

	addr := fmt.Sprintf(":%d", s.port)
	log.Printf("[API] Starting server on %s", addr)
	log.Printf("[API] Available endpoints:")
	log.Printf("[API]   GET    /servers - List all servers")
	log.Printf("[API]   GET    /servers/running - List running servers")
	log.Printf("[API]   POST   /servers/create - Create a new server")
	log.Printf("[API]   POST   /servers/start - Start a server")
	log.Printf("[API]   POST   /servers/stop - Stop a server")
	log.Printf("[API]   POST   /servers/restart - Restart a server")
	log.Printf("[API]   DELETE /servers/delete - Delete a server")
	log.Printf("[API]   POST   /servers/command - Send command to server")
	log.Printf("[API]   GET    /servers/logs - Stream server logs")

	return http.ListenAndServe(addr, handler)
}
