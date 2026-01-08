/**
 * TypeScript types and client for the OwnHost API
 */

// Request types
export interface CreateServerRequest {
  name: string;
  template: string;
}

export interface SendCommandRequest {
  command: string;
}

// Response types
export interface SuccessResponse {
  message: string;
}

export interface ErrorResponse {
  error: string;
}

export interface ListServersResponse {
  servers: string[];
}

// Client configuration
export interface OwnHostClientConfig {
  baseUrl: string;
}

/**
 * Client for interacting with the OwnHost API
 */
export class OwnHostClient {
  private baseUrl: string;

  constructor(config: OwnHostClientConfig) {
    this.baseUrl = config.baseUrl.replace(/\/$/, ""); // Remove trailing slash
  }

  /**
   * Create a new server from a template
   */
  async createServer(name: string, template: string): Promise<SuccessResponse> {
    const response = await fetch(`${this.baseUrl}/servers/create`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ name, template } as CreateServerRequest),
    });

    if (!response.ok) {
      const error = await response.json() as ErrorResponse;
      throw new Error(error.error);
    }

    return await response.json() as SuccessResponse;
  }

  /**
   * Start a server
   */
  async startServer(name: string): Promise<SuccessResponse> {
    const response = await fetch(`${this.baseUrl}/servers/start?name=${encodeURIComponent(name)}`, {
      method: "POST",
    });

    if (!response.ok) {
      const error = await response.json() as ErrorResponse;
      throw new Error(error.error);
    }

    return await response.json() as SuccessResponse;
  }

  /**
   * Stop a server
   */
  async stopServer(name: string): Promise<SuccessResponse> {
    const response = await fetch(`${this.baseUrl}/servers/stop?name=${encodeURIComponent(name)}`, {
      method: "POST",
    });

    if (!response.ok) {
      const error = await response.json() as ErrorResponse;
      throw new Error(error.error);
    }

    return await response.json() as SuccessResponse;
  }

  /**
   * Restart a server
   */
  async restartServer(name: string): Promise<SuccessResponse> {
    const response = await fetch(`${this.baseUrl}/servers/restart?name=${encodeURIComponent(name)}`, {
      method: "POST",
    });

    if (!response.ok) {
      const error = await response.json() as ErrorResponse;
      throw new Error(error.error);
    }

    return await response.json() as SuccessResponse;
  }

  /**
   * Stop and delete a server
   */
  async deleteServer(name: string): Promise<SuccessResponse> {
    const response = await fetch(`${this.baseUrl}/servers/delete?name=${encodeURIComponent(name)}`, {
      method: "DELETE",
    });

    if (!response.ok) {
      const error = await response.json() as ErrorResponse;
      throw new Error(error.error);
    }

    return await response.json() as SuccessResponse;
  }

  /**
   * List all servers
   */
  async listServers(): Promise<string[]> {
    const response = await fetch(`${this.baseUrl}/servers`);

    if (!response.ok) {
      const error = await response.json() as ErrorResponse;
      throw new Error(error.error);
    }

    const data = await response.json() as ListServersResponse;
    return data.servers;
  }

  /**
   * List running servers
   */
  async listRunningServers(): Promise<string[]> {
    const response = await fetch(`${this.baseUrl}/servers/running`);

    if (!response.ok) {
      const error = await response.json() as ErrorResponse;
      throw new Error(error.error);
    }

    const data = await response.json() as ListServersResponse;
    return data.servers;
  }

  /**
   * Send a command to a running server
   */
  async sendCommand(name: string, command: string): Promise<SuccessResponse> {
    const response = await fetch(`${this.baseUrl}/servers/command?name=${encodeURIComponent(name)}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ command } as SendCommandRequest),
    });

    if (!response.ok) {
      const error = await response.json() as ErrorResponse;
      throw new Error(error.error);
    }

    return await response.json() as SuccessResponse;
  }

  /**
   * Stream logs from a server
   * @param name Server name
   * @param follow If true, stream logs continuously and indefinitely (like docker logs -f). If false, return existing logs and close.
   * @param onLog Callback function that receives each log line
   */
  async streamLogs(
    name: string,
    follow: boolean,
    onLog: (line: string) => void
  ): Promise<void> {
    const response = await fetch(
      `${this.baseUrl}/servers/logs?name=${encodeURIComponent(name)}&follow=${follow}`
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
            onLog(line);
          }
        }
      }
    } finally {
      reader.releaseLock();
    }
  }
}
