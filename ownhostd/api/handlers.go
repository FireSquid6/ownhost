package api

import (
	"encoding/json"
	"log"
	"net/http"

	servermanager "github.com/firesquid6/ownhost/ownhostd/server-manager"
)

type API struct {
	serverManager *servermanager.ServerManager
}

func NewAPI(sm *servermanager.ServerManager) *API {
	return &API{
		serverManager: sm,
	}
}

type CreateServerRequest struct {
	Name     string `json:"name"`
	Template string `json:"template"`
}

type ErrorResponse struct {
	Error string `json:"error"`
}

type SuccessResponse struct {
	Message string `json:"message"`
}

type ListServersResponse struct {
	Servers []string `json:"servers"`
}

func (a *API) HandleCreateServer(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var req CreateServerRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		log.Printf("[API] Failed to decode create server request: %v", err)
		respondJSON(w, http.StatusBadRequest, ErrorResponse{Error: "Invalid request body"})
		return
	}

	if req.Name == "" || req.Template == "" {
		log.Printf("[API] Create server request missing required fields")
		respondJSON(w, http.StatusBadRequest, ErrorResponse{Error: "name and template are required"})
		return
	}

	log.Printf("[API] Creating server '%s' from template '%s'", req.Name, req.Template)
	if err := a.serverManager.MakeServer(req.Name, req.Template); err != nil {
		log.Printf("[API] Failed to create server '%s': %v", req.Name, err)
		respondJSON(w, http.StatusInternalServerError, ErrorResponse{Error: err.Error()})
		return
	}

	log.Printf("[API] Successfully created server '%s'", req.Name)
	respondJSON(w, http.StatusCreated, SuccessResponse{Message: "Server created successfully"})
}

func (a *API) HandleStartServer(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	serverName := r.URL.Query().Get("name")
	if serverName == "" {
		log.Printf("[API] Start server request missing name parameter")
		respondJSON(w, http.StatusBadRequest, ErrorResponse{Error: "name parameter is required"})
		return
	}

	log.Printf("[API] Starting server '%s'", serverName)
	if err := a.serverManager.StartServer(r.Context(), serverName); err != nil {
		log.Printf("[API] Failed to start server '%s': %v", serverName, err)
		respondJSON(w, http.StatusInternalServerError, ErrorResponse{Error: err.Error()})
		return
	}

	log.Printf("[API] Successfully started server '%s'", serverName)
	respondJSON(w, http.StatusOK, SuccessResponse{Message: "Server started successfully"})
}

func (a *API) HandleStopServer(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	serverName := r.URL.Query().Get("name")
	if serverName == "" {
		log.Printf("[API] Stop server request missing name parameter")
		respondJSON(w, http.StatusBadRequest, ErrorResponse{Error: "name parameter is required"})
		return
	}

	log.Printf("[API] Stopping server '%s'", serverName)
	if err := a.serverManager.StopServer(r.Context(), serverName); err != nil {
		log.Printf("[API] Failed to stop server '%s': %v", serverName, err)
		respondJSON(w, http.StatusInternalServerError, ErrorResponse{Error: err.Error()})
		return
	}

	log.Printf("[API] Successfully stopped server '%s'", serverName)
	respondJSON(w, http.StatusOK, SuccessResponse{Message: "Server stopped successfully"})
}

func (a *API) HandleRestartServer(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	serverName := r.URL.Query().Get("name")
	if serverName == "" {
		log.Printf("[API] Restart server request missing name parameter")
		respondJSON(w, http.StatusBadRequest, ErrorResponse{Error: "name parameter is required"})
		return
	}

	log.Printf("[API] Restarting server '%s'", serverName)
	if err := a.serverManager.RestartServer(r.Context(), serverName); err != nil {
		log.Printf("[API] Failed to restart server '%s': %v", serverName, err)
		respondJSON(w, http.StatusInternalServerError, ErrorResponse{Error: err.Error()})
		return
	}

	log.Printf("[API] Successfully restarted server '%s'", serverName)
	respondJSON(w, http.StatusOK, SuccessResponse{Message: "Server restarted successfully"})
}

func (a *API) HandleDeleteServer(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodDelete {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	serverName := r.URL.Query().Get("name")
	if serverName == "" {
		log.Printf("[API] Delete server request missing name parameter")
		respondJSON(w, http.StatusBadRequest, ErrorResponse{Error: "name parameter is required"})
		return
	}

	log.Printf("[API] Deleting server '%s'", serverName)
	if err := a.serverManager.DeleteServer(r.Context(), serverName); err != nil {
		log.Printf("[API] Failed to delete server '%s': %v", serverName, err)
		respondJSON(w, http.StatusInternalServerError, ErrorResponse{Error: err.Error()})
		return
	}

	log.Printf("[API] Successfully deleted server '%s'", serverName)
	respondJSON(w, http.StatusOK, SuccessResponse{Message: "Server deleted successfully"})
}

func (a *API) HandleListRunning(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	servers, err := a.serverManager.ListRunning(r.Context())
	if err != nil {
		log.Printf("[API] Failed to list running servers: %v", err)
		respondJSON(w, http.StatusInternalServerError, ErrorResponse{Error: err.Error()})
		return
	}

	log.Printf("[API] Listed %d running server(s)", len(servers))
	respondJSON(w, http.StatusOK, ListServersResponse{Servers: servers})
}

func (a *API) HandleListAll(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	servers, err := a.serverManager.ListAll()
	if err != nil {
		log.Printf("[API] Failed to list all servers: %v", err)
		respondJSON(w, http.StatusInternalServerError, ErrorResponse{Error: err.Error()})
		return
	}

	log.Printf("[API] Listed %d total server(s)", len(servers))
	respondJSON(w, http.StatusOK, ListServersResponse{Servers: servers})
}

type SendCommandRequest struct {
	Command string `json:"command"`
}

func (a *API) HandleSendCommand(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	serverName := r.URL.Query().Get("name")
	if serverName == "" {
		log.Printf("[API] Send command request missing name parameter")
		respondJSON(w, http.StatusBadRequest, ErrorResponse{Error: "name parameter is required"})
		return
	}

	var req SendCommandRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		log.Printf("[API] Failed to decode send command request: %v", err)
		respondJSON(w, http.StatusBadRequest, ErrorResponse{Error: "Invalid request body"})
		return
	}

	if req.Command == "" {
		log.Printf("[API] Send command request missing command")
		respondJSON(w, http.StatusBadRequest, ErrorResponse{Error: "command is required"})
		return
	}

	log.Printf("[API] Sending command to server '%s': %s", serverName, req.Command)
	if err := a.serverManager.SendCommand(r.Context(), serverName, req.Command); err != nil {
		log.Printf("[API] Failed to send command to server '%s': %v", serverName, err)
		respondJSON(w, http.StatusInternalServerError, ErrorResponse{Error: err.Error()})
		return
	}

	log.Printf("[API] Successfully sent command to server '%s'", serverName)
	respondJSON(w, http.StatusOK, SuccessResponse{Message: "Command sent successfully"})
}

func (a *API) HandleStreamLogs(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	serverName := r.URL.Query().Get("name")
	if serverName == "" {
		log.Printf("[API] Stream logs request missing name parameter")
		respondJSON(w, http.StatusBadRequest, ErrorResponse{Error: "name parameter is required"})
		return
	}

	// Check if client wants to follow logs (default: true)
	follow := true
	if followParam := r.URL.Query().Get("follow"); followParam == "false" {
		follow = false
	}

	log.Printf("[API] Streaming logs for server '%s' (follow=%v)", serverName, follow)
	logs, err := a.serverManager.StreamLogs(r.Context(), serverName, follow)
	if err != nil {
		log.Printf("[API] Failed to stream logs for server '%s': %v", serverName, err)
		respondJSON(w, http.StatusInternalServerError, ErrorResponse{Error: err.Error()})
		return
	}
	defer logs.Close()

	// Set headers for streaming
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("X-Content-Type-Options", "nosniff")

	// Flush headers
	if flusher, ok := w.(http.Flusher); ok {
		flusher.Flush()
	}

	// Stream logs to client
	buf := make([]byte, 4096)
	bytesStreamed := 0
	for {
		n, err := logs.Read(buf)
		if n > 0 {
			bytesStreamed += n
			if _, writeErr := w.Write(buf[:n]); writeErr != nil {
				log.Printf("[API] Client disconnected while streaming logs for '%s': %v", serverName, writeErr)
				return
			}
			if flusher, ok := w.(http.Flusher); ok {
				flusher.Flush()
			}
		}
		if err != nil {
			break
		}
	}
	log.Printf("[API] Finished streaming logs for server '%s' (%d bytes)", serverName, bytesStreamed)
}

func respondJSON(w http.ResponseWriter, status int, data interface{}) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(data)
}
