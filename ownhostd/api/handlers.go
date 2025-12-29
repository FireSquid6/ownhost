package api

import (
	"encoding/json"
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
		respondJSON(w, http.StatusBadRequest, ErrorResponse{Error: "Invalid request body"})
		return
	}

	if req.Name == "" || req.Template == "" {
		respondJSON(w, http.StatusBadRequest, ErrorResponse{Error: "name and template are required"})
		return
	}

	if err := a.serverManager.MakeServer(req.Name, req.Template); err != nil {
		respondJSON(w, http.StatusInternalServerError, ErrorResponse{Error: err.Error()})
		return
	}

	respondJSON(w, http.StatusCreated, SuccessResponse{Message: "Server created successfully"})
}

func (a *API) HandleStartServer(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	serverName := r.URL.Query().Get("name")
	if serverName == "" {
		respondJSON(w, http.StatusBadRequest, ErrorResponse{Error: "name parameter is required"})
		return
	}

	if err := a.serverManager.StartServer(r.Context(), serverName); err != nil {
		respondJSON(w, http.StatusInternalServerError, ErrorResponse{Error: err.Error()})
		return
	}

	respondJSON(w, http.StatusOK, SuccessResponse{Message: "Server started successfully"})
}

func (a *API) HandleDeleteServer(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodDelete {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	serverName := r.URL.Query().Get("name")
	if serverName == "" {
		respondJSON(w, http.StatusBadRequest, ErrorResponse{Error: "name parameter is required"})
		return
	}

	if err := a.serverManager.DeleteServer(r.Context(), serverName); err != nil {
		respondJSON(w, http.StatusInternalServerError, ErrorResponse{Error: err.Error()})
		return
	}

	respondJSON(w, http.StatusOK, SuccessResponse{Message: "Server deleted successfully"})
}

func (a *API) HandleListRunning(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	servers, err := a.serverManager.ListRunning(r.Context())
	if err != nil {
		respondJSON(w, http.StatusInternalServerError, ErrorResponse{Error: err.Error()})
		return
	}

	respondJSON(w, http.StatusOK, ListServersResponse{Servers: servers})
}

func (a *API) HandleListAll(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	servers, err := a.serverManager.ListAll()
	if err != nil {
		respondJSON(w, http.StatusInternalServerError, ErrorResponse{Error: err.Error()})
		return
	}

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
		respondJSON(w, http.StatusBadRequest, ErrorResponse{Error: "name parameter is required"})
		return
	}

	var req SendCommandRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		respondJSON(w, http.StatusBadRequest, ErrorResponse{Error: "Invalid request body"})
		return
	}

	if req.Command == "" {
		respondJSON(w, http.StatusBadRequest, ErrorResponse{Error: "command is required"})
		return
	}

	if err := a.serverManager.SendCommand(r.Context(), serverName, req.Command); err != nil {
		respondJSON(w, http.StatusInternalServerError, ErrorResponse{Error: err.Error()})
		return
	}

	respondJSON(w, http.StatusOK, SuccessResponse{Message: "Command sent successfully"})
}

func (a *API) HandleStreamLogs(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	serverName := r.URL.Query().Get("name")
	if serverName == "" {
		respondJSON(w, http.StatusBadRequest, ErrorResponse{Error: "name parameter is required"})
		return
	}

	// Check if client wants to follow logs (default: true)
	follow := true
	if followParam := r.URL.Query().Get("follow"); followParam == "false" {
		follow = false
	}

	logs, err := a.serverManager.StreamLogs(r.Context(), serverName, follow)
	if err != nil {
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
	for {
		n, err := logs.Read(buf)
		if n > 0 {
			if _, writeErr := w.Write(buf[:n]); writeErr != nil {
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
}

func respondJSON(w http.ResponseWriter, status int, data interface{}) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(data)
}
