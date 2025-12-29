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

func respondJSON(w http.ResponseWriter, status int, data interface{}) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(data)
}
