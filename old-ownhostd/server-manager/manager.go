package servermanager

import (
	"context"
	"fmt"
	"io"
	"os"
	"path/filepath"

	"github.com/docker/docker/api/types/container"
	"github.com/docker/docker/api/types/filters"
	"github.com/docker/docker/pkg/stdcopy"
	"github.com/docker/go-connections/nat"
	"github.com/firesquid6/ownhost/ownhostd/runfile"
)

type ServerManager struct {
	baseDir      string
	dockerClient DockerClient
}

func NewServerManager(baseDir string, dockerClient DockerClient) (*ServerManager, error) {
	if err := os.MkdirAll(filepath.Join(baseDir, "servers"), 0755); err != nil {
		return nil, fmt.Errorf("failed to create servers directory: %w", err)
	}
	if err := os.MkdirAll(filepath.Join(baseDir, "templates"), 0755); err != nil {
		return nil, fmt.Errorf("failed to create templates directory: %w", err)
	}

	return &ServerManager{
		baseDir:      baseDir,
		dockerClient: dockerClient,
	}, nil
}

func (sm *ServerManager) MakeServer(name, template string) error {
	templateDir := filepath.Join(sm.baseDir, "templates", template)
	serverDir := filepath.Join(sm.baseDir, "servers", name)

	if _, err := os.Stat(templateDir); os.IsNotExist(err) {
		return fmt.Errorf("template %s does not exist", template)
	}

	if _, err := os.Stat(serverDir); err == nil {
		return fmt.Errorf("server %s already exists", name)
	}

	if err := copyDir(templateDir, serverDir); err != nil {
		return fmt.Errorf("failed to copy template: %w", err)
	}

	return nil
}

func (sm *ServerManager) StartServer(ctx context.Context, name string) error {
	serverDir := filepath.Join(sm.baseDir, "servers", name)
	runfilePath := filepath.Join(serverDir, "runfile.json")

	if _, err := os.Stat(serverDir); os.IsNotExist(err) {
		return fmt.Errorf("server %s does not exist", name)
	}

	rf, err := runfile.ReadFromFile(runfilePath)
	if err != nil {
		return fmt.Errorf("failed to read runfile: %w", err)
	}

	containerName := fmt.Sprintf("ownhost-server-%s", name)

	containers, err := sm.dockerClient.ContainerList(ctx, container.ListOptions{
		Filters: filters.NewArgs(filters.Arg("name", containerName)),
		All:     true,
	})
	if err != nil {
		return fmt.Errorf("failed to list containers: %w", err)
	}

	if len(containers) > 0 {
		if containers[0].State == "running" {
			return fmt.Errorf("server %s is already running", name)
		}
		if err := sm.dockerClient.ContainerStart(ctx, containers[0].ID, container.StartOptions{}); err != nil {
			return fmt.Errorf("failed to start existing container: %w", err)
		}
		return nil
	}

	portBindings := nat.PortMap{}
	exposedPorts := nat.PortSet{}
	for _, port := range rf.Ports {
		portStr := fmt.Sprintf("%d/tcp", port)
		natPort := nat.Port(portStr)
		exposedPorts[natPort] = struct{}{}
		portBindings[natPort] = []nat.PortBinding{
			{
				HostIP:   "0.0.0.0",
				HostPort: fmt.Sprintf("%d", port),
			},
		}
	}

	// Docker requires absolute paths for volume mounts
	absServerDir, err := filepath.Abs(serverDir)
	if err != nil {
		return fmt.Errorf("failed to get absolute path: %w", err)
	}

	containerConfig := &container.Config{
		Image: rf.Image,
		Env: []string{
			"DISABLE_FRP=true",
			fmt.Sprintf("COMMAND=%s", rf.Command),
		},
		ExposedPorts: exposedPorts,
		// Enable stdin/stdout/stderr for interactive commands
		// Note: We don't use Tty because it would disable log multiplexing
		// and break our log streaming (stdcopy.StdCopy expects multiplexed logs)
		AttachStdin:  true,
		AttachStdout: true,
		AttachStderr: true,
		OpenStdin:    true,
	}

	hostConfig := &container.HostConfig{
		Binds:        []string{fmt.Sprintf("%s:/program", absServerDir)},
		PortBindings: portBindings,
	}

	resp, err := sm.dockerClient.ContainerCreate(ctx, containerConfig, hostConfig, nil, nil, containerName)
	if err != nil {
		return fmt.Errorf("failed to create container: %w", err)
	}

	if err := sm.dockerClient.ContainerStart(ctx, resp.ID, container.StartOptions{}); err != nil {
		return fmt.Errorf("failed to start container: %w", err)
	}

	return nil
}

func (sm *ServerManager) StopServer(ctx context.Context, name string) error {
	containerName := fmt.Sprintf("ownhost-server-%s", name)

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

	timeout := 10
	if err := sm.dockerClient.ContainerStop(ctx, containers[0].ID, container.StopOptions{Timeout: &timeout}); err != nil {
		return fmt.Errorf("failed to stop container: %w", err)
	}

	return nil
}

func (sm *ServerManager) RestartServer(ctx context.Context, name string) error {
	containerName := fmt.Sprintf("ownhost-server-%s", name)

	containers, err := sm.dockerClient.ContainerList(ctx, container.ListOptions{
		Filters: filters.NewArgs(filters.Arg("name", containerName)),
		All:     true,
	})
	if err != nil {
		return fmt.Errorf("failed to list containers: %w", err)
	}

	if len(containers) == 0 {
		return fmt.Errorf("server %s does not exist", name)
	}

	// Stop the container if it's running
	if containers[0].State == "running" {
		timeout := 10
		if err := sm.dockerClient.ContainerStop(ctx, containers[0].ID, container.StopOptions{Timeout: &timeout}); err != nil {
			return fmt.Errorf("failed to stop container: %w", err)
		}
	}

	// Start the container
	if err := sm.dockerClient.ContainerStart(ctx, containers[0].ID, container.StartOptions{}); err != nil {
		return fmt.Errorf("failed to start container: %w", err)
	}

	return nil
}

func (sm *ServerManager) DeleteServer(ctx context.Context, name string) error {
	containerName := fmt.Sprintf("ownhost-server-%s", name)

	containers, err := sm.dockerClient.ContainerList(ctx, container.ListOptions{
		Filters: filters.NewArgs(filters.Arg("name", containerName)),
		All:     true,
	})
	if err != nil {
		return fmt.Errorf("failed to list containers: %w", err)
	}

	if len(containers) > 0 {
		if containers[0].State == "running" {
			timeout := 10
			if err := sm.dockerClient.ContainerStop(ctx, containers[0].ID, container.StopOptions{Timeout: &timeout}); err != nil {
				return fmt.Errorf("failed to stop container: %w", err)
			}
		}
		if err := sm.dockerClient.ContainerRemove(ctx, containers[0].ID, container.RemoveOptions{}); err != nil {
			return fmt.Errorf("failed to remove container: %w", err)
		}
	}

	serverDir := filepath.Join(sm.baseDir, "servers", name)
	if _, err := os.Stat(serverDir); err == nil {
		if err := os.RemoveAll(serverDir); err != nil {
			return fmt.Errorf("failed to remove server directory: %w", err)
		}
	}

	return nil
}

func (sm *ServerManager) ListRunning(ctx context.Context) ([]string, error) {
	containers, err := sm.dockerClient.ContainerList(ctx, container.ListOptions{
		Filters: filters.NewArgs(filters.Arg("name", "ownhost-server-")),
	})
	if err != nil {
		return nil, fmt.Errorf("failed to list containers: %w", err)
	}

	running := make([]string, 0, len(containers))
	for _, c := range containers {
		for _, name := range c.Names {
			if len(name) > len("/ownhost-server-") {
				serverName := name[len("/ownhost-server-"):]
				running = append(running, serverName)
			}
		}
	}

	return running, nil
}

func (sm *ServerManager) ListAll() ([]string, error) {
	serversDir := filepath.Join(sm.baseDir, "servers")

	entries, err := os.ReadDir(serversDir)
	if err != nil {
		return nil, fmt.Errorf("failed to read servers directory: %w", err)
	}

	servers := make([]string, 0, len(entries))
	for _, entry := range entries {
		if entry.IsDir() {
			servers = append(servers, entry.Name())
		}
	}

	return servers, nil
}

func (sm *ServerManager) SendCommand(ctx context.Context, name, command string) error {
	containerName := fmt.Sprintf("ownhost-server-%s", name)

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

	// Attach to the container's stdin
	attachOptions := container.AttachOptions{
		Stream: true,
		Stdin:  true,
	}

	resp, err := sm.dockerClient.ContainerAttach(ctx, containers[0].ID, attachOptions)
	if err != nil {
		return fmt.Errorf("failed to attach to container: %w", err)
	}
	defer resp.Close()

	// Send the command followed by a newline
	commandLine := command + "\n"
	if _, err := resp.Conn.Write([]byte(commandLine)); err != nil {
		return fmt.Errorf("failed to write command: %w", err)
	}

	return nil
}

func (sm *ServerManager) StreamLogs(ctx context.Context, name string, follow bool) (io.ReadCloser, error) {
	containerName := fmt.Sprintf("ownhost-server-%s", name)

	containers, err := sm.dockerClient.ContainerList(ctx, container.ListOptions{
		Filters: filters.NewArgs(filters.Arg("name", containerName)),
	})
	if err != nil {
		return nil, fmt.Errorf("failed to list containers: %w", err)
	}

	if len(containers) == 0 {
		return nil, fmt.Errorf("server %s is not running", name)
	}

	if containers[0].State != "running" {
		return nil, fmt.Errorf("server %s is not running (state: %s)", name, containers[0].State)
	}

	logOptions := container.LogsOptions{
		ShowStdout: true,
		ShowStderr: true,
		Follow:     follow,
		Timestamps: true,
		Tail:       "50", // Get all historical logs
	}

	logs, err := sm.dockerClient.ContainerLogs(ctx, containers[0].ID, logOptions)
	if err != nil {
		return nil, fmt.Errorf("failed to get container logs: %w", err)
	}

	// Docker multiplexes stdout and stderr with 8-byte headers
	// We need to demultiplex this into a single clean stream
	pipeReader, pipeWriter := io.Pipe()

	go func() {
		defer logs.Close()
		defer pipeWriter.Close()

		// Demultiplex Docker's stdout/stderr stream into a single output
		// Both stdout and stderr go to the same pipe writer
		_, err := stdcopy.StdCopy(pipeWriter, pipeWriter, logs)
		if err != nil && err != io.EOF {
			pipeWriter.CloseWithError(fmt.Errorf("failed to demultiplex logs: %w", err))
		}
	}()

	return pipeReader, nil
}

func copyDir(src, dst string) error {
	return filepath.Walk(src, func(path string, info os.FileInfo, err error) error {
		if err != nil {
			return err
		}

		relPath, err := filepath.Rel(src, path)
		if err != nil {
			return err
		}

		dstPath := filepath.Join(dst, relPath)

		if info.IsDir() {
			return os.MkdirAll(dstPath, info.Mode())
		}

		srcFile, err := os.Open(path)
		if err != nil {
			return err
		}
		defer srcFile.Close()

		dstFile, err := os.Create(dstPath)
		if err != nil {
			return err
		}
		defer dstFile.Close()

		if _, err := io.Copy(dstFile, srcFile); err != nil {
			return err
		}

		return os.Chmod(dstPath, info.Mode())
	})
}
