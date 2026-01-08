package servermanager

import (
	"bytes"
	"context"
	"io"
	"net"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/docker/docker/api/types"
	"github.com/docker/docker/api/types/container"
	"github.com/docker/docker/api/types/network"
	specs "github.com/opencontainers/image-spec/specs-go/v1"
	"github.com/firesquid6/ownhost/ownhostd/runfile"
)

// mockDockerClient implements a mock Docker client for testing
type mockDockerClient struct {
	listContainersFunc    func(context.Context, container.ListOptions) ([]types.Container, error)
	createContainerFunc   func(context.Context, *container.Config, *container.HostConfig, *network.NetworkingConfig, *specs.Platform, string) (container.CreateResponse, error)
	startContainerFunc    func(context.Context, string, container.StartOptions) error
	stopContainerFunc     func(context.Context, string, container.StopOptions) error
	removeContainerFunc   func(context.Context, string, container.RemoveOptions) error
	attachContainerFunc   func(context.Context, string, container.AttachOptions) (types.HijackedResponse, error)
	execCreateFunc        func(context.Context, string, container.ExecOptions) (types.IDResponse, error)
	execAttachFunc        func(context.Context, string, container.ExecStartOptions) (types.HijackedResponse, error)
	containerLogsFunc     func(context.Context, string, container.LogsOptions) (io.ReadCloser, error)
}

func (m *mockDockerClient) ContainerList(ctx context.Context, opts container.ListOptions) ([]types.Container, error) {
	if m.listContainersFunc != nil {
		return m.listContainersFunc(ctx, opts)
	}
	return []types.Container{}, nil
}

func (m *mockDockerClient) ContainerCreate(ctx context.Context, config *container.Config, hostConfig *container.HostConfig, networkingConfig *network.NetworkingConfig, platformConfig *specs.Platform, containerName string) (container.CreateResponse, error) {
	if m.createContainerFunc != nil {
		return m.createContainerFunc(ctx, config, hostConfig, networkingConfig, platformConfig, containerName)
	}
	return container.CreateResponse{ID: "mock-container-id"}, nil
}

func (m *mockDockerClient) ContainerStart(ctx context.Context, containerID string, opts container.StartOptions) error {
	if m.startContainerFunc != nil {
		return m.startContainerFunc(ctx, containerID, opts)
	}
	return nil
}

func (m *mockDockerClient) ContainerStop(ctx context.Context, containerID string, opts container.StopOptions) error {
	if m.stopContainerFunc != nil {
		return m.stopContainerFunc(ctx, containerID, opts)
	}
	return nil
}

func (m *mockDockerClient) ContainerRemove(ctx context.Context, containerID string, opts container.RemoveOptions) error {
	if m.removeContainerFunc != nil {
		return m.removeContainerFunc(ctx, containerID, opts)
	}
	return nil
}

func (m *mockDockerClient) ContainerAttach(ctx context.Context, containerID string, opts container.AttachOptions) (types.HijackedResponse, error) {
	if m.attachContainerFunc != nil {
		return m.attachContainerFunc(ctx, containerID, opts)
	}
	return types.HijackedResponse{}, nil
}

func (m *mockDockerClient) ContainerExecCreate(ctx context.Context, containerID string, config container.ExecOptions) (types.IDResponse, error) {
	if m.execCreateFunc != nil {
		return m.execCreateFunc(ctx, containerID, config)
	}
	return types.IDResponse{ID: "mock-exec-id"}, nil
}

func (m *mockDockerClient) ContainerExecAttach(ctx context.Context, execID string, config container.ExecStartOptions) (types.HijackedResponse, error) {
	if m.execAttachFunc != nil {
		return m.execAttachFunc(ctx, execID, config)
	}
	return types.HijackedResponse{}, nil
}

func (m *mockDockerClient) ContainerLogs(ctx context.Context, containerID string, options container.LogsOptions) (io.ReadCloser, error) {
	if m.containerLogsFunc != nil {
		return m.containerLogsFunc(ctx, containerID, options)
	}
	return &mockLogsReader{}, nil
}

// Test helpers
func setupTestEnvironment(t *testing.T) (string, *ServerManager) {
	baseDir := t.TempDir()
	mockClient := &mockDockerClient{}
	sm, err := NewServerManager(baseDir, mockClient)
	if err != nil {
		t.Fatalf("Failed to create server manager: %v", err)
	}
	return baseDir, sm
}

func createTestTemplate(t *testing.T, baseDir, name string) {
	templateDir := filepath.Join(baseDir, "templates", name)
	if err := os.MkdirAll(templateDir, 0755); err != nil {
		t.Fatalf("Failed to create template directory: %v", err)
	}

	// Create a test file in the template
	testFile := filepath.Join(templateDir, "test.txt")
	if err := os.WriteFile(testFile, []byte("test content"), 0644); err != nil {
		t.Fatalf("Failed to create test file: %v", err)
	}

	// Create a test runfile
	rf := &runfile.Runfile{
		Id:      name,
		Image:   "test/image:latest",
		Command: "test command",
		Ports:   []int{25565, 8080},
	}
	if err := rf.WriteToFile(filepath.Join(templateDir, "runfile.json")); err != nil {
		t.Fatalf("Failed to create runfile: %v", err)
	}
}

func createTestServer(t *testing.T, baseDir, name string) {
	serverDir := filepath.Join(baseDir, "servers", name)
	if err := os.MkdirAll(serverDir, 0755); err != nil {
		t.Fatalf("Failed to create server directory: %v", err)
	}

	rf := &runfile.Runfile{
		Id:      name,
		Image:   "test/image:latest",
		Command: "test command",
		Ports:   []int{25565},
	}
	if err := rf.WriteToFile(filepath.Join(serverDir, "runfile.json")); err != nil {
		t.Fatalf("Failed to create runfile: %v", err)
	}
}

// Tests for NewServerManager
func TestNewServerManager(t *testing.T) {
	baseDir := t.TempDir()
	mockClient := &mockDockerClient{}

	sm, err := NewServerManager(baseDir, mockClient)
	if err != nil {
		t.Fatalf("NewServerManager failed: %v", err)
	}

	if sm.baseDir != baseDir {
		t.Errorf("Expected baseDir %s, got %s", baseDir, sm.baseDir)
	}

	// Check that directories were created
	serversDir := filepath.Join(baseDir, "servers")
	if _, err := os.Stat(serversDir); os.IsNotExist(err) {
		t.Error("servers directory was not created")
	}

	templatesDir := filepath.Join(baseDir, "templates")
	if _, err := os.Stat(templatesDir); os.IsNotExist(err) {
		t.Error("templates directory was not created")
	}
}

// Tests for MakeServer
func TestMakeServer(t *testing.T) {
	tests := []struct {
		name        string
		serverName  string
		template    string
		setupFunc   func(t *testing.T, baseDir string)
		wantErr     bool
		errContains string
	}{
		{
			name:       "successful server creation",
			serverName: "test-server",
			template:   "minecraft",
			setupFunc: func(t *testing.T, baseDir string) {
				createTestTemplate(t, baseDir, "minecraft")
			},
			wantErr: false,
		},
		{
			name:        "template does not exist",
			serverName:  "test-server",
			template:    "nonexistent",
			wantErr:     true,
			errContains: "does not exist",
		},
		{
			name:       "server already exists",
			serverName: "existing-server",
			template:   "minecraft",
			setupFunc: func(t *testing.T, baseDir string) {
				createTestTemplate(t, baseDir, "minecraft")
				createTestServer(t, baseDir, "existing-server")
			},
			wantErr:     true,
			errContains: "already exists",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			baseDir, sm := setupTestEnvironment(t)

			if tt.setupFunc != nil {
				tt.setupFunc(t, baseDir)
			}

			err := sm.MakeServer(tt.serverName, tt.template)

			if tt.wantErr {
				if err == nil {
					t.Error("Expected error but got none")
				} else if tt.errContains != "" && !contains(err.Error(), tt.errContains) {
					t.Errorf("Expected error containing %q, got %q", tt.errContains, err.Error())
				}
			} else {
				if err != nil {
					t.Errorf("Unexpected error: %v", err)
				}

				// Verify server was created
				serverDir := filepath.Join(baseDir, "servers", tt.serverName)
				if _, err := os.Stat(serverDir); os.IsNotExist(err) {
					t.Error("Server directory was not created")
				}

				// Verify files were copied
				testFile := filepath.Join(serverDir, "test.txt")
				content, err := os.ReadFile(testFile)
				if err != nil {
					t.Errorf("Failed to read copied file: %v", err)
				}
				if string(content) != "test content" {
					t.Errorf("File content mismatch, got %q", string(content))
				}

				// Verify runfile was copied
				runfilePath := filepath.Join(serverDir, "runfile.json")
				if _, err := os.Stat(runfilePath); os.IsNotExist(err) {
					t.Error("Runfile was not copied")
				}
			}
		})
	}
}

// Tests for ListAll
func TestListAll(t *testing.T) {
	tests := []struct {
		name          string
		setupFunc     func(t *testing.T, baseDir string)
		expectedCount int
		expectedNames []string
	}{
		{
			name:          "no servers",
			expectedCount: 0,
			expectedNames: []string{},
		},
		{
			name: "one server",
			setupFunc: func(t *testing.T, baseDir string) {
				createTestServer(t, baseDir, "server1")
			},
			expectedCount: 1,
			expectedNames: []string{"server1"},
		},
		{
			name: "multiple servers",
			setupFunc: func(t *testing.T, baseDir string) {
				createTestServer(t, baseDir, "server1")
				createTestServer(t, baseDir, "server2")
				createTestServer(t, baseDir, "server3")
			},
			expectedCount: 3,
			expectedNames: []string{"server1", "server2", "server3"},
		},
		{
			name: "ignores files in servers directory",
			setupFunc: func(t *testing.T, baseDir string) {
				createTestServer(t, baseDir, "server1")
				// Create a file (not directory) in servers/
				serversDir := filepath.Join(baseDir, "servers")
				os.WriteFile(filepath.Join(serversDir, "somefile.txt"), []byte("test"), 0644)
			},
			expectedCount: 1,
			expectedNames: []string{"server1"},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			baseDir, sm := setupTestEnvironment(t)

			if tt.setupFunc != nil {
				tt.setupFunc(t, baseDir)
			}

			servers, err := sm.ListAll()
			if err != nil {
				t.Fatalf("ListAll failed: %v", err)
			}

			if len(servers) != tt.expectedCount {
				t.Errorf("Expected %d servers, got %d", tt.expectedCount, len(servers))
			}

			for _, expected := range tt.expectedNames {
				if !containsString(servers, expected) {
					t.Errorf("Expected server %q not found in list", expected)
				}
			}
		})
	}
}

// Tests for StartServer
func TestStartServer(t *testing.T) {
	tests := []struct {
		name        string
		serverName  string
		setupFunc   func(t *testing.T, baseDir string, mock *mockDockerClient)
		wantErr     bool
		errContains string
	}{
		{
			name:       "start new server successfully",
			serverName: "test-server",
			setupFunc: func(t *testing.T, baseDir string, mock *mockDockerClient) {
				createTestServer(t, baseDir, "test-server")
				mock.listContainersFunc = func(ctx context.Context, opts container.ListOptions) ([]types.Container, error) {
					return []types.Container{}, nil
				}
			},
			wantErr: false,
		},
		{
			name:       "restart existing stopped container",
			serverName: "test-server",
			setupFunc: func(t *testing.T, baseDir string, mock *mockDockerClient) {
				createTestServer(t, baseDir, "test-server")
				mock.listContainersFunc = func(ctx context.Context, opts container.ListOptions) ([]types.Container, error) {
					return []types.Container{
						{
							ID:    "existing-container-id",
							State: "stopped",
							Names: []string{"/ownhost-server-test-server"},
						},
					}, nil
				}
			},
			wantErr: false,
		},
		{
			name:       "error when server already running",
			serverName: "test-server",
			setupFunc: func(t *testing.T, baseDir string, mock *mockDockerClient) {
				createTestServer(t, baseDir, "test-server")
				mock.listContainersFunc = func(ctx context.Context, opts container.ListOptions) ([]types.Container, error) {
					return []types.Container{
						{
							ID:    "running-container-id",
							State: "running",
							Names: []string{"/ownhost-server-test-server"},
						},
					}, nil
				}
			},
			wantErr:     true,
			errContains: "already running",
		},
		{
			name:        "error when server does not exist",
			serverName:  "nonexistent-server",
			wantErr:     true,
			errContains: "does not exist",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			baseDir := t.TempDir()
			mockClient := &mockDockerClient{}

			if tt.setupFunc != nil {
				tt.setupFunc(t, baseDir, mockClient)
			}

			sm, err := NewServerManager(baseDir, mockClient)
			if err != nil {
				t.Fatalf("Failed to create server manager: %v", err)
			}

			err = sm.StartServer(context.Background(), tt.serverName)

			if tt.wantErr {
				if err == nil {
					t.Error("Expected error but got none")
				} else if tt.errContains != "" && !contains(err.Error(), tt.errContains) {
					t.Errorf("Expected error containing %q, got %q", tt.errContains, err.Error())
				}
			} else {
				if err != nil {
					t.Errorf("Unexpected error: %v", err)
				}
			}
		})
	}
}

// Tests for DeleteServer
func TestDeleteServer(t *testing.T) {
	tests := []struct {
		name        string
		serverName  string
		setupFunc   func(t *testing.T, baseDir string, mock *mockDockerClient)
		wantErr     bool
		errContains string
	}{
		{
			name:       "delete server with running container",
			serverName: "test-server",
			setupFunc: func(t *testing.T, baseDir string, mock *mockDockerClient) {
				createTestServer(t, baseDir, "test-server")
				mock.listContainersFunc = func(ctx context.Context, opts container.ListOptions) ([]types.Container, error) {
					return []types.Container{
						{
							ID:    "container-id",
							State: "running",
							Names: []string{"/ownhost-server-test-server"},
						},
					}, nil
				}
			},
			wantErr: false,
		},
		{
			name:       "delete server with stopped container",
			serverName: "test-server",
			setupFunc: func(t *testing.T, baseDir string, mock *mockDockerClient) {
				createTestServer(t, baseDir, "test-server")
				mock.listContainersFunc = func(ctx context.Context, opts container.ListOptions) ([]types.Container, error) {
					return []types.Container{
						{
							ID:    "container-id",
							State: "stopped",
							Names: []string{"/ownhost-server-test-server"},
						},
					}, nil
				}
			},
			wantErr: false,
		},
		{
			name:       "delete server without container",
			serverName: "test-server",
			setupFunc: func(t *testing.T, baseDir string, mock *mockDockerClient) {
				createTestServer(t, baseDir, "test-server")
				mock.listContainersFunc = func(ctx context.Context, opts container.ListOptions) ([]types.Container, error) {
					return []types.Container{}, nil
				}
			},
			wantErr: false,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			baseDir := t.TempDir()
			mockClient := &mockDockerClient{}

			if tt.setupFunc != nil {
				tt.setupFunc(t, baseDir, mockClient)
			}

			sm, err := NewServerManager(baseDir, mockClient)
			if err != nil {
				t.Fatalf("Failed to create server manager: %v", err)
			}

			serverDir := filepath.Join(baseDir, "servers", tt.serverName)

			err = sm.DeleteServer(context.Background(), tt.serverName)

			if tt.wantErr {
				if err == nil {
					t.Error("Expected error but got none")
				} else if tt.errContains != "" && !contains(err.Error(), tt.errContains) {
					t.Errorf("Expected error containing %q, got %q", tt.errContains, err.Error())
				}
			} else {
				if err != nil {
					t.Errorf("Unexpected error: %v", err)
				}

				// Verify server directory was deleted
				if _, err := os.Stat(serverDir); !os.IsNotExist(err) {
					t.Error("Server directory still exists after deletion")
				}
			}
		})
	}
}

// Tests for StopServer
func TestStopServer(t *testing.T) {
	tests := []struct {
		name        string
		serverName  string
		setupFunc   func(t *testing.T, mock *mockDockerClient)
		wantErr     bool
		errContains string
	}{
		{
			name:       "stop running server successfully",
			serverName: "test-server",
			setupFunc: func(t *testing.T, mock *mockDockerClient) {
				mock.listContainersFunc = func(ctx context.Context, opts container.ListOptions) ([]types.Container, error) {
					return []types.Container{
						{
							ID:    "container-id",
							State: "running",
							Names: []string{"/ownhost-server-test-server"},
						},
					}, nil
				}
			},
			wantErr: false,
		},
		{
			name:       "error when server not found",
			serverName: "test-server",
			setupFunc: func(t *testing.T, mock *mockDockerClient) {
				mock.listContainersFunc = func(ctx context.Context, opts container.ListOptions) ([]types.Container, error) {
					return []types.Container{}, nil
				}
			},
			wantErr:     true,
			errContains: "not running",
		},
		{
			name:       "error when server already stopped",
			serverName: "test-server",
			setupFunc: func(t *testing.T, mock *mockDockerClient) {
				mock.listContainersFunc = func(ctx context.Context, opts container.ListOptions) ([]types.Container, error) {
					return []types.Container{
						{
							ID:    "container-id",
							State: "stopped",
							Names: []string{"/ownhost-server-test-server"},
						},
					}, nil
				}
			},
			wantErr:     true,
			errContains: "not running",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			baseDir := t.TempDir()
			mockClient := &mockDockerClient{}

			if tt.setupFunc != nil {
				tt.setupFunc(t, mockClient)
			}

			sm, err := NewServerManager(baseDir, mockClient)
			if err != nil {
				t.Fatalf("Failed to create server manager: %v", err)
			}

			err = sm.StopServer(context.Background(), tt.serverName)

			if tt.wantErr {
				if err == nil {
					t.Error("Expected error but got none")
				} else if tt.errContains != "" && !contains(err.Error(), tt.errContains) {
					t.Errorf("Expected error containing %q, got %q", tt.errContains, err.Error())
				}
			} else {
				if err != nil {
					t.Errorf("Unexpected error: %v", err)
				}
			}
		})
	}
}

// Tests for RestartServer
func TestRestartServer(t *testing.T) {
	tests := []struct {
		name        string
		serverName  string
		setupFunc   func(t *testing.T, mock *mockDockerClient)
		wantErr     bool
		errContains string
	}{
		{
			name:       "restart running server successfully",
			serverName: "test-server",
			setupFunc: func(t *testing.T, mock *mockDockerClient) {
				mock.listContainersFunc = func(ctx context.Context, opts container.ListOptions) ([]types.Container, error) {
					return []types.Container{
						{
							ID:    "container-id",
							State: "running",
							Names: []string{"/ownhost-server-test-server"},
						},
					}, nil
				}
			},
			wantErr: false,
		},
		{
			name:       "restart stopped server successfully",
			serverName: "test-server",
			setupFunc: func(t *testing.T, mock *mockDockerClient) {
				mock.listContainersFunc = func(ctx context.Context, opts container.ListOptions) ([]types.Container, error) {
					return []types.Container{
						{
							ID:    "container-id",
							State: "stopped",
							Names: []string{"/ownhost-server-test-server"},
						},
					}, nil
				}
			},
			wantErr: false,
		},
		{
			name:       "error when server does not exist",
			serverName: "test-server",
			setupFunc: func(t *testing.T, mock *mockDockerClient) {
				mock.listContainersFunc = func(ctx context.Context, opts container.ListOptions) ([]types.Container, error) {
					return []types.Container{}, nil
				}
			},
			wantErr:     true,
			errContains: "does not exist",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			baseDir := t.TempDir()
			mockClient := &mockDockerClient{}

			if tt.setupFunc != nil {
				tt.setupFunc(t, mockClient)
			}

			sm, err := NewServerManager(baseDir, mockClient)
			if err != nil {
				t.Fatalf("Failed to create server manager: %v", err)
			}

			err = sm.RestartServer(context.Background(), tt.serverName)

			if tt.wantErr {
				if err == nil {
					t.Error("Expected error but got none")
				} else if tt.errContains != "" && !contains(err.Error(), tt.errContains) {
					t.Errorf("Expected error containing %q, got %q", tt.errContains, err.Error())
				}
			} else {
				if err != nil {
					t.Errorf("Unexpected error: %v", err)
				}
			}
		})
	}
}

// Tests for ListRunning
func TestListRunning(t *testing.T) {
	tests := []struct {
		name          string
		setupFunc     func(t *testing.T, mock *mockDockerClient)
		expectedCount int
		expectedNames []string
	}{
		{
			name: "no running servers",
			setupFunc: func(t *testing.T, mock *mockDockerClient) {
				mock.listContainersFunc = func(ctx context.Context, opts container.ListOptions) ([]types.Container, error) {
					return []types.Container{}, nil
				}
			},
			expectedCount: 0,
			expectedNames: []string{},
		},
		{
			name: "one running server",
			setupFunc: func(t *testing.T, mock *mockDockerClient) {
				mock.listContainersFunc = func(ctx context.Context, opts container.ListOptions) ([]types.Container, error) {
					return []types.Container{
						{
							ID:    "container1",
							State: "running",
							Names: []string{"/ownhost-server-server1"},
						},
					}, nil
				}
			},
			expectedCount: 1,
			expectedNames: []string{"server1"},
		},
		{
			name: "multiple running servers",
			setupFunc: func(t *testing.T, mock *mockDockerClient) {
				mock.listContainersFunc = func(ctx context.Context, opts container.ListOptions) ([]types.Container, error) {
					return []types.Container{
						{
							ID:    "container1",
							State: "running",
							Names: []string{"/ownhost-server-server1"},
						},
						{
							ID:    "container2",
							State: "running",
							Names: []string{"/ownhost-server-server2"},
						},
						{
							ID:    "container3",
							State: "running",
							Names: []string{"/ownhost-server-minecraft"},
						},
					}, nil
				}
			},
			expectedCount: 3,
			expectedNames: []string{"server1", "server2", "minecraft"},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			baseDir := t.TempDir()
			mockClient := &mockDockerClient{}

			if tt.setupFunc != nil {
				tt.setupFunc(t, mockClient)
			}

			sm, err := NewServerManager(baseDir, mockClient)
			if err != nil {
				t.Fatalf("Failed to create server manager: %v", err)
			}

			servers, err := sm.ListRunning(context.Background())
			if err != nil {
				t.Fatalf("ListRunning failed: %v", err)
			}

			if len(servers) != tt.expectedCount {
				t.Errorf("Expected %d servers, got %d", tt.expectedCount, len(servers))
			}

			for _, expected := range tt.expectedNames {
				if !containsString(servers, expected) {
					t.Errorf("Expected server %q not found in list", expected)
				}
			}
		})
	}
}

// Tests for SendCommand
func TestSendCommand(t *testing.T) {
	tests := []struct {
		name        string
		serverName  string
		command     string
		setupFunc   func(t *testing.T, mock *mockDockerClient)
		wantErr     bool
		errContains string
	}{
		{
			name:       "send command successfully",
			serverName: "test-server",
			command:    "say Hello World",
			setupFunc: func(t *testing.T, mock *mockDockerClient) {
				mock.listContainersFunc = func(ctx context.Context, opts container.ListOptions) ([]types.Container, error) {
					return []types.Container{
						{
							ID:    "container-id",
							State: "running",
							Names: []string{"/ownhost-server-test-server"},
						},
					}, nil
				}
				mock.attachContainerFunc = func(ctx context.Context, containerID string, opts container.AttachOptions) (types.HijackedResponse, error) {
					// Create a mock connection
					return types.HijackedResponse{
						Conn: &mockConn{},
					}, nil
				}
			},
			wantErr: false,
		},
		{
			name:        "error when server not running",
			serverName:  "test-server",
			command:     "say Hello",
			setupFunc: func(t *testing.T, mock *mockDockerClient) {
				mock.listContainersFunc = func(ctx context.Context, opts container.ListOptions) ([]types.Container, error) {
					return []types.Container{}, nil
				}
			},
			wantErr:     true,
			errContains: "not running",
		},
		{
			name:       "error when server is stopped",
			serverName: "test-server",
			command:    "say Hello",
			setupFunc: func(t *testing.T, mock *mockDockerClient) {
				mock.listContainersFunc = func(ctx context.Context, opts container.ListOptions) ([]types.Container, error) {
					return []types.Container{
						{
							ID:    "container-id",
							State: "stopped",
							Names: []string{"/ownhost-server-test-server"},
						},
					}, nil
				}
			},
			wantErr:     true,
			errContains: "not running",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			baseDir := t.TempDir()
			mockClient := &mockDockerClient{}

			if tt.setupFunc != nil {
				tt.setupFunc(t, mockClient)
			}

			sm, err := NewServerManager(baseDir, mockClient)
			if err != nil {
				t.Fatalf("Failed to create server manager: %v", err)
			}

			err = sm.SendCommand(context.Background(), tt.serverName, tt.command)

			if tt.wantErr {
				if err == nil {
					t.Error("Expected error but got none")
				} else if tt.errContains != "" && !contains(err.Error(), tt.errContains) {
					t.Errorf("Expected error containing %q, got %q", tt.errContains, err.Error())
				}
			} else {
				if err != nil {
					t.Errorf("Unexpected error: %v", err)
				}
			}
		})
	}
}

// mockConn is a mock implementation of net.Conn for testing
type mockConn struct {
	writtenData []byte
}

func (m *mockConn) Read(b []byte) (n int, err error) {
	return 0, nil
}

func (m *mockConn) Write(b []byte) (n int, err error) {
	m.writtenData = append(m.writtenData, b...)
	return len(b), nil
}

func (m *mockConn) Close() error {
	return nil
}

func (m *mockConn) LocalAddr() net.Addr {
	return &net.TCPAddr{}
}

func (m *mockConn) RemoteAddr() net.Addr {
	return &net.TCPAddr{}
}

func (m *mockConn) SetDeadline(t time.Time) error {
	return nil
}

func (m *mockConn) SetReadDeadline(t time.Time) error {
	return nil
}

func (m *mockConn) SetWriteDeadline(t time.Time) error {
	return nil
}

// mockLogsReader is a mock implementation of io.ReadCloser for testing log streaming
type mockLogsReader struct {
	data   []byte
	offset int
	closed bool
}

func newMockLogsReader(data string) *mockLogsReader {
	// Docker multiplexes stdout/stderr with 8-byte headers:
	// Byte 0: Stream type (1=stdout, 2=stderr)
	// Bytes 1-3: Reserved (zeros)
	// Bytes 4-7: Frame size (uint32, big endian)
	// Following bytes: The actual data
	payload := []byte(data)
	header := make([]byte, 8)
	header[0] = 1 // stdout
	// Bytes 1-3 are already zero
	// Bytes 4-7: frame size (big endian)
	frameSize := uint32(len(payload))
	header[4] = byte(frameSize >> 24)
	header[5] = byte(frameSize >> 16)
	header[6] = byte(frameSize >> 8)
	header[7] = byte(frameSize)

	// Combine header and payload
	multiplexedData := append(header, payload...)

	return &mockLogsReader{
		data: multiplexedData,
	}
}

func (m *mockLogsReader) Read(p []byte) (n int, err error) {
	if m.closed {
		return 0, io.EOF
	}
	if m.offset >= len(m.data) {
		return 0, io.EOF
	}
	n = copy(p, m.data[m.offset:])
	m.offset += n
	return n, nil
}

func (m *mockLogsReader) Close() error {
	m.closed = true
	return nil
}

// Tests for StreamLogs
func TestStreamLogs(t *testing.T) {
	tests := []struct {
		name        string
		serverName  string
		follow      bool
		setupFunc   func(t *testing.T, mock *mockDockerClient)
		wantErr     bool
		errContains string
		expectData  string
	}{
		{
			name:       "stream logs successfully with follow",
			serverName: "test-server",
			follow:     true,
			setupFunc: func(t *testing.T, mock *mockDockerClient) {
				mock.listContainersFunc = func(ctx context.Context, opts container.ListOptions) ([]types.Container, error) {
					return []types.Container{
						{
							ID:    "container-id",
							State: "running",
							Names: []string{"/ownhost-server-test-server"},
						},
					}, nil
				}
				mock.containerLogsFunc = func(ctx context.Context, containerID string, opts container.LogsOptions) (io.ReadCloser, error) {
					if !opts.ShowStdout || !opts.ShowStderr {
						t.Error("Expected both stdout and stderr to be enabled")
					}
					if !opts.Follow {
						t.Error("Expected follow to be true")
					}
					return newMockLogsReader("test log output\n"), nil
				}
			},
			wantErr:    false,
			expectData: "test log output\n",
		},
		{
			name:       "stream logs successfully without follow",
			serverName: "test-server",
			follow:     false,
			setupFunc: func(t *testing.T, mock *mockDockerClient) {
				mock.listContainersFunc = func(ctx context.Context, opts container.ListOptions) ([]types.Container, error) {
					return []types.Container{
						{
							ID:    "container-id",
							State: "running",
							Names: []string{"/ownhost-server-test-server"},
						},
					}, nil
				}
				mock.containerLogsFunc = func(ctx context.Context, containerID string, opts container.LogsOptions) (io.ReadCloser, error) {
					if opts.Follow {
						t.Error("Expected follow to be false")
					}
					return newMockLogsReader("historical logs\n"), nil
				}
			},
			wantErr:    false,
			expectData: "historical logs\n",
		},
		{
			name:       "error when server not running",
			serverName: "test-server",
			follow:     true,
			setupFunc: func(t *testing.T, mock *mockDockerClient) {
				mock.listContainersFunc = func(ctx context.Context, opts container.ListOptions) ([]types.Container, error) {
					return []types.Container{}, nil
				}
			},
			wantErr:     true,
			errContains: "not running",
		},
		{
			name:       "error when server is stopped",
			serverName: "test-server",
			follow:     true,
			setupFunc: func(t *testing.T, mock *mockDockerClient) {
				mock.listContainersFunc = func(ctx context.Context, opts container.ListOptions) ([]types.Container, error) {
					return []types.Container{
						{
							ID:    "container-id",
							State: "stopped",
							Names: []string{"/ownhost-server-test-server"},
						},
					}, nil
				}
			},
			wantErr:     true,
			errContains: "not running",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			baseDir := t.TempDir()
			mockClient := &mockDockerClient{}

			if tt.setupFunc != nil {
				tt.setupFunc(t, mockClient)
			}

			sm, err := NewServerManager(baseDir, mockClient)
			if err != nil {
				t.Fatalf("Failed to create server manager: %v", err)
			}

			reader, err := sm.StreamLogs(context.Background(), tt.serverName, tt.follow)

			if tt.wantErr {
				if err == nil {
					t.Error("Expected error but got none")
				} else if tt.errContains != "" && !contains(err.Error(), tt.errContains) {
					t.Errorf("Expected error containing %q, got %q", tt.errContains, err.Error())
				}
			} else {
				if err != nil {
					t.Errorf("Unexpected error: %v", err)
				}
				if reader == nil {
					t.Fatal("Expected reader but got nil")
				}
				defer reader.Close()

				// Read the data from the reader
				buf := new(bytes.Buffer)
				_, err := io.Copy(buf, reader)
				if err != nil {
					t.Errorf("Failed to read from logs: %v", err)
				}

				if buf.String() != tt.expectData {
					t.Errorf("Expected data %q, got %q", tt.expectData, buf.String())
				}
			}
		})
	}
}

// Helper functions
func contains(s, substr string) bool {
	return len(s) >= len(substr) && (s == substr || len(substr) == 0 || stringContains(s, substr))
}

func stringContains(s, substr string) bool {
	for i := 0; i <= len(s)-len(substr); i++ {
		if s[i:i+len(substr)] == substr {
			return true
		}
	}
	return false
}

func containsString(slice []string, s string) bool {
	for _, item := range slice {
		if item == s {
			return true
		}
	}
	return false
}
