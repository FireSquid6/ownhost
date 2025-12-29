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
	mux.HandleFunc("/servers/delete", s.api.HandleDeleteServer)
	mux.HandleFunc("/servers/command", s.api.HandleSendCommand)
	mux.HandleFunc("/servers/logs", s.api.HandleStreamLogs)

	addr := fmt.Sprintf(":%d", s.port)
	log.Printf("Starting API server on %s", addr)
	return http.ListenAndServe(addr, mux)
}
