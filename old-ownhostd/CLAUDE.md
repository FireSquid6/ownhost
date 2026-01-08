# Server Manager Development Guide

This document outlines the process for adding new features to the server-manager package.

## Architecture Overview

The server-manager package manages game servers running in Docker containers. It consists of:

- **ServerManager** - Main struct that orchestrates server operations
- **DockerClient** - Interface for Docker operations (allows mocking in tests)
- **Manager methods** - Operations like MakeServer, StartServer, DeleteServer, etc.
- **Test suite** - Comprehensive unit tests with mocked Docker client

## Directory Structure

```
server-manager/
├── manager.go           # Main ServerManager implementation
├── manager_test.go      # Test suite with mocks
├── docker_client.go     # DockerClient interface definition
└── docs.md             # This file
```

## Adding a New Feature: Step-by-Step Checklist

### 1. Update DockerClient Interface (if needed)

If your feature requires new Docker operations, add them to the `DockerClient` interface in `docker_client.go`.

**Example:**
```go
type DockerClient interface {
    // Existing methods...
    ContainerList(ctx context.Context, options container.ListOptions) ([]types.Container, error)

    // Add new method here
    ContainerAttach(ctx context.Context, containerID string, options container.AttachOptions) (types.HijackedResponse, error)
}
```

**Important:** The `*client.Client` from Docker SDK must automatically implement all methods in this interface. If signatures don't match, you'll get a compile error.

### 2. Implement the Method in ServerManager

Add your method to the `ServerManager` struct in `manager.go`.

**Method Signature Patterns:**
- Read operations: `func (sm *ServerManager) MethodName() (result, error)`
- Operations requiring context: `func (sm *ServerManager) MethodName(ctx context.Context, ...) error`
- Operations with parameters: `func (sm *ServerManager) MethodName(ctx context.Context, name string, ...) error`

**Example:**
```go
func (sm *ServerManager) SendCommand(ctx context.Context, name, command string) error {
    // 1. Validate inputs
    if name == "" {
        return fmt.Errorf("server name cannot be empty")
    }

    // 2. Get container information
    containerName := fmt.Sprintf("ownhost-server-%s", name)
    containers, err := sm.dockerClient.ContainerList(ctx, container.ListOptions{
        Filters: filters.NewArgs(filters.Arg("name", containerName)),
    })
    if err != nil {
        return fmt.Errorf("failed to list containers: %w", err)
    }

    // 3. Perform validation
    if len(containers) == 0 {
        return fmt.Errorf("server %s is not running", name)
    }

    // 4. Execute the operation
    // ... Docker operations ...

    return nil
}
```

**Error Handling Best Practices:**
- Always wrap errors with context: `fmt.Errorf("failed to X: %w", err)`
- Provide user-friendly error messages
- Validate inputs early
- Check container state before operations

### 3. Write Comprehensive Tests

Add tests in `manager_test.go` following the established patterns.

#### 3.1. Update mockDockerClient

Add mock function fields for any new DockerClient methods:

```go
type mockDockerClient struct {
    // Existing fields...
    attachContainerFunc func(context.Context, string, container.AttachOptions) (types.HijackedResponse, error)
}

// Implement the method
func (m *mockDockerClient) ContainerAttach(ctx context.Context, containerID string, opts container.AttachOptions) (types.HijackedResponse, error) {
    if m.attachContainerFunc != nil {
        return m.attachContainerFunc(ctx, containerID, opts)
    }
    return types.HijackedResponse{}, nil
}
```

#### 3.2. Write Table-Driven Tests

Follow this pattern for comprehensive test coverage:

```go
func TestYourMethod(t *testing.T) {
    tests := []struct {
        name        string
        serverName  string
        // ... other inputs
        setupFunc   func(t *testing.T, baseDir string, mock *mockDockerClient)
        wantErr     bool
        errContains string
    }{
        {
            name:       "successful operation",
            serverName: "test-server",
            setupFunc: func(t *testing.T, baseDir string, mock *mockDockerClient) {
                // Set up test environment
                createTestServer(t, baseDir, "test-server")

                // Configure mock behavior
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
            name:        "error case - server not found",
            serverName:  "nonexistent",
            setupFunc: func(t *testing.T, baseDir string, mock *mockDockerClient) {
                mock.listContainersFunc = func(ctx context.Context, opts container.ListOptions) ([]types.Container, error) {
                    return []types.Container{}, nil
                }
            },
            wantErr:     true,
            errContains: "not running",
        },
        // Add more test cases for different scenarios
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

            err = sm.YourMethod(context.Background(), tt.serverName, ...)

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
```

#### 3.3. Test Coverage Goals

Aim for **>80% test coverage**. Test these scenarios:
- ✓ Successful operation (happy path)
- ✓ Server doesn't exist
- ✓ Server is stopped (when it should be running)
- ✓ Docker API errors
- ✓ Invalid inputs
- ✓ Edge cases specific to your feature

**Run tests:**
```bash
cd server-manager
go test -v                    # Run all tests
go test -v -run TestYourMethod # Run specific test
go test -v -cover             # Run with coverage report
```

### 4. Add HTTP API Endpoint

Add the corresponding HTTP endpoint in `api/handlers.go`.

#### 4.1. Define Request/Response Types

```go
type YourFeatureRequest struct {
    Field1 string `json:"field1"`
    Field2 int    `json:"field2"`
}

type YourFeatureResponse struct {
    Result string `json:"result"`
}
```

#### 4.2. Implement Handler

```go
func (a *API) HandleYourFeature(w http.ResponseWriter, r *http.Request) {
    // 1. Check HTTP method
    if r.Method != http.MethodPost {
        http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
        return
    }

    // 2. Get URL parameters
    serverName := r.URL.Query().Get("name")
    if serverName == "" {
        respondJSON(w, http.StatusBadRequest, ErrorResponse{Error: "name parameter is required"})
        return
    }

    // 3. Parse request body (if needed)
    var req YourFeatureRequest
    if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
        respondJSON(w, http.StatusBadRequest, ErrorResponse{Error: "Invalid request body"})
        return
    }

    // 4. Validate input
    if req.Field1 == "" {
        respondJSON(w, http.StatusBadRequest, ErrorResponse{Error: "field1 is required"})
        return
    }

    // 5. Call ServerManager method
    if err := a.serverManager.YourMethod(r.Context(), serverName, req.Field1); err != nil {
        respondJSON(w, http.StatusInternalServerError, ErrorResponse{Error: err.Error()})
        return
    }

    // 6. Return success response
    respondJSON(w, http.StatusOK, SuccessResponse{Message: "Operation successful"})
}
```

#### 4.3. Register Route

Add the route in `api/server.go`:

```go
func (s *Server) Start() error {
    mux := http.NewServeMux()

    // Existing routes...
    mux.HandleFunc("/servers", s.api.HandleListAll)

    // Add your route
    mux.HandleFunc("/servers/your-feature", s.api.HandleYourFeature)

    // ...
}
```

### 5. Update TypeScript Client

When you add or modify HTTP API endpoints, you must update the TypeScript client in `client/index.ts` to maintain type safety and provide a convenient API for frontend applications.

#### 5.1. Add Request/Response Types

Add TypeScript interfaces that match the Go structs in `api/handlers.go`:

```typescript
// Request types
export interface YourFeatureRequest {
  field1: string;
  field2: number;
}

// Response types (if custom response needed beyond SuccessResponse)
export interface YourFeatureResponse {
  result: string;
}
```

#### 5.2. Add Client Method

Add a method to the `OwnHostClient` class that calls your new endpoint:

```typescript
/**
 * Brief description of what this method does
 */
async yourFeature(name: string, field1: string, field2: number): Promise<SuccessResponse> {
  const response = await fetch(
    `${this.baseUrl}/servers/your-feature?name=${encodeURIComponent(name)}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ field1, field2 } as YourFeatureRequest),
    }
  );

  if (!response.ok) {
    const error = await response.json() as ErrorResponse;
    throw new Error(error.error);
  }

  return await response.json() as SuccessResponse;
}
```

#### 5.3. Method Patterns

Follow these patterns based on the endpoint type:

**GET endpoint (no body):**
```typescript
async getMethod(name: string): Promise<CustomResponse> {
  const response = await fetch(
    `${this.baseUrl}/servers/endpoint?name=${encodeURIComponent(name)}`
  );

  if (!response.ok) {
    const error = await response.json() as ErrorResponse;
    throw new Error(error.error);
  }

  return await response.json() as CustomResponse;
}
```

**POST endpoint with body:**
```typescript
async postMethod(name: string, data: RequestType): Promise<SuccessResponse> {
  const response = await fetch(
    `${this.baseUrl}/servers/endpoint?name=${encodeURIComponent(name)}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(data as RequestType),
    }
  );

  if (!response.ok) {
    const error = await response.json() as ErrorResponse;
    throw new Error(error.error);
  }

  return await response.json() as SuccessResponse;
}
```

**DELETE endpoint:**
```typescript
async deleteMethod(name: string): Promise<SuccessResponse> {
  const response = await fetch(
    `${this.baseUrl}/servers/endpoint?name=${encodeURIComponent(name)}`,
    {
      method: "DELETE",
    }
  );

  if (!response.ok) {
    const error = await response.json() as ErrorResponse;
    throw new Error(error.error);
  }

  return await response.json() as SuccessResponse;
}
```

**Streaming endpoint:**
```typescript
async streamMethod(
  name: string,
  follow: boolean,
  onData: (chunk: string) => void
): Promise<void> {
  const response = await fetch(
    `${this.baseUrl}/servers/endpoint?name=${encodeURIComponent(name)}&follow=${follow}`
  );

  if (!response.ok) {
    const error = await response.json() as ErrorResponse;
    throw new Error(error.error);
  }

  if (!response.body) {
    throw new Error("Response body is null");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) {
        break;
      }

      const chunk = decoder.decode(value, { stream: true });
      const lines = chunk.split("\n");

      for (const line of lines) {
        if (line.trim()) {
          onData(line);
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}
```

#### 5.4. Client Update Checklist

When adding or modifying API endpoints, always:
- ✓ Add matching TypeScript types for request/response
- ✓ Add method to `OwnHostClient` class
- ✓ Use proper HTTP method (GET, POST, DELETE)
- ✓ Encode URL parameters with `encodeURIComponent()`
- ✓ Include error handling (check `response.ok`)
- ✓ Add JSDoc comment describing the method
- ✓ Follow existing naming conventions (camelCase for TypeScript)
- ✓ Match parameter order to Go implementation where possible

### 6. Update Documentation

Update `api/README.md` with the new endpoint:

```markdown
### Your Feature Name
**POST** `/servers/your-feature?name=<server-name>`

Description of what this endpoint does.

Request body:
\`\`\`json
{
  "field1": "value1",
  "field2": 123
}
\`\`\`

Response (200):
\`\`\`json
{
  "message": "Operation successful"
}
\`\`\`
```

### 7. Build and Verify

**Final verification checklist:**

```bash
# 1. Run all tests
cd server-manager
go test -v -cover

# 2. Build the project
cd ..
go build .

# 3. Run all package tests
go test ./...

# 4. Verify no unused imports or other issues
go vet ./...
```

All steps should complete without errors.

## Common Patterns

### Container Name Format
Always use: `fmt.Sprintf("ownhost-server-%s", name)`

### Checking if Server is Running
```go
containers, err := sm.dockerClient.ContainerList(ctx, container.ListOptions{
    Filters: filters.NewArgs(filters.Arg("name", containerName)),
})
if err != nil {
    return fmt.Errorf("failed to list containers: %w", err)
}

if len(containers) == 0 {
    return fmt.Errorf("server %s is not running", name)
}

if containers[0].State != "running" {
    return fmt.Errorf("server %s is not running (state: %s)", name, containers[0].State)
}
```

### File System Operations
```go
serverDir := filepath.Join(sm.baseDir, "servers", name)

// Check if exists
if _, err := os.Stat(serverDir); os.IsNotExist(err) {
    return fmt.Errorf("server %s does not exist", name)
}

// Read runfile
runfilePath := filepath.Join(serverDir, "runfile.json")
rf, err := runfile.ReadFromFile(runfilePath)
if err != nil {
    return fmt.Errorf("failed to read runfile: %w", err)
}
```

## Testing Helpers

### Available Helper Functions

- `setupTestEnvironment(t)` - Creates temp directory and ServerManager with mock client
- `createTestTemplate(t, baseDir, name)` - Creates a test template with runfile
- `createTestServer(t, baseDir, name)` - Creates a test server with runfile
- `contains(s, substr)` - Checks if string contains substring
- `containsString(slice, s)` - Checks if string slice contains string

### Creating Mock Responses

**For Container Lists:**
```go
mock.listContainersFunc = func(ctx context.Context, opts container.ListOptions) ([]types.Container, error) {
    return []types.Container{
        {
            ID:    "container-id",
            State: "running",
            Names: []string{"/ownhost-server-test-server"},
        },
    }, nil
}
```

**For HijackedResponse (stdin/stdout attach):**
```go
mock.attachContainerFunc = func(ctx context.Context, containerID string, opts container.AttachOptions) (types.HijackedResponse, error) {
    return types.HijackedResponse{
        Conn: &mockConn{},
    }, nil
}
```

## Common Pitfalls to Avoid

1. **Don't forget to update DockerClient interface** - If you add Docker operations, the interface must be updated first
2. **Don't use `*client.Client` directly** - Always use the `DockerClient` interface
3. **Don't skip error wrapping** - Use `fmt.Errorf("context: %w", err)` for all errors
4. **Don't forget both happy and error paths** - Test success AND failure cases
5. **Don't hardcode paths** - Always use `filepath.Join()` and respect `sm.baseDir`
6. **Don't forget to close resources** - Use `defer resp.Close()` for responses
7. **Don't skip input validation** - Validate all user inputs before operations
8. **Don't use generic error messages** - Include context (server name, operation, etc.)

## Example: Complete Feature Addition

See the `SendCommand` implementation for a complete example:
- DockerClient interface: `docker_client.go:19-21`
- Implementation: `manager.go:199-236`
- Tests: `manager_test.go:600-694`
- API handler: `api/handlers.go:136-165`
- Route registration: `api/server.go:31`
- Documentation: `api/README.md:75-92`

## Questions?

When in doubt, follow the existing patterns in the codebase. Every method follows the same structure for consistency and maintainability.
