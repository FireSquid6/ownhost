import type { AsyncEmptyFallible, EmptyFallible } from "./fallible";
import type { FileSystem } from "./filesystem";
import { err, success } from "./fallible";
import { createJavaSymlink } from "./java";
import { readConfig } from "./config";
import type { Subprocess, SubprocessFactory } from "./subprocess";
import { BunSubprocessFactory } from "./subprocess";
import path from "path";
import { addCleanup } from "./cleanup";
import { parsePropertiesFileWithComments, serializePropertiesFileWithComments } from "./properties-reader";

export type SupportedJavaVersion = 8 | 16 | 17 | 21 | 25;

export interface MinecraftServerOptions {
  filesystem: FileSystem;
  javaVersion: SupportedJavaVersion;
  subprocessFactory?: SubprocessFactory;
  stopTimeoutMs?: number;
}

// make any of these methods async if needed
export class MinecraftServer {
  private fs: FileSystem;
  private subprocess: Subprocess | null = null;
  private subprocessFactory: SubprocessFactory;
  private javaVersion: 8 | 16 | 17 | 21 | 25;
  private logBuffer: string[] = [];
  private readonly MAX_LOG_LINES = 10000;
  private stopTimeoutMs: number;
  private streamableOutput: ReadableStream<Uint8Array> | null = null;

  constructor(options: MinecraftServerOptions) {
    this.fs = options.filesystem;
    this.javaVersion = options.javaVersion ?? 21;
    this.subprocessFactory = options.subprocessFactory ?? new BunSubprocessFactory();
    this.stopTimeoutMs = options.stopTimeoutMs ?? 30000;

    addCleanup(async () => {
      if (this.subprocess) {
        await this.stopServer();
      }
    });
  }


  async setupJava(javaInstallDir: string): AsyncEmptyFallible {
    const symlinkPath = path.join(this.fs.getCwd(), "java");
    console.log(`Initializing java to ${symlinkPath}`);
    return await createJavaSymlink(
      this.javaVersion,
      javaInstallDir,
      symlinkPath
    );
  }

  verifyIntegrity(): EmptyFallible {
    // ensure that the java file exists
    if (!this.fs.exists("./java")) {
      return err("No java executable file");
    }

    if (!this.fs.exists("server.jar")) {
      return err("No server.jar file");
    }

    return success();
  }

  // get and set values in the server.properties file
  //
  // These do not change if the server is running
  setProperty(key: string, value: string, comment?: string): void{
    const text = this.fs.readFile("./server.properties");
    const properties = parsePropertiesFileWithComments(text);


    // we don't need to worry about this being "slow," since there will
    // only ever be like 50 properties at most, and we have already iterated
    // through the file anyways
    const property = properties.entries.find(p => p.key === key);

    if (property) {
      property.value = value;
      property.commentsBefore = comment !== undefined ? [comment] : property.commentsBefore;
    } else {
      properties.entries.push({
        key,
        value,
        commentsBefore: comment === undefined ? [] : [comment],
      });
    }

    const serialized = serializePropertiesFileWithComments(properties);
    this.fs.writeFile("./server.properties", serialized);
  }


  getProperty(key: string): string | undefined {
    const text = this.fs.readFile("./server.properties");
    const properties = parsePropertiesFileWithComments(text);

    const p = properties.entries.find(p => p.key === key);

    return p?.value;
  }

  startServer(port?: number): EmptyFallible {
    if (port) {
      this.setProperty("port", `${port}`, `WARNING!!! Do not change this port. Ownhost needs it to be ${port} for the proxy to work correctly`);
    }

    if (this.subprocess !== null) {
      return err("Server is currently running");
    }

    const [config, configErr] = readConfig(this.fs, ".");
    if (configErr || !config) {
      return err(`Failed to read config: ${configErr}`);
    }

    try {
      this.subprocess = this.subprocessFactory.spawn(
        ["./java", `-Xmx${config.ram}`, "-jar", "server.jar", "nogui"],
        {
          stdin: "pipe",
          stdout: "pipe",
          stderr: "pipe",
          cwd: this.fs.getCwd(),
        }
      );

      // Tee the stdout stream so we can both buffer and stream logs
      const [bufferStream, streamableStream] = this.subprocess.stdout.tee();
      this.streamableOutput = streamableStream;

      this.captureLogsInBackground(bufferStream);

      return success();
    } catch (e) {
      this.subprocess = null;
      this.streamableOutput = null;
      return err(`Failed to start server: ${e}`);
    }
  }

  isRunning(): boolean {
    return this.subprocess !== null;
  }

  private async captureLogsInBackground(stream: ReadableStream<Uint8Array>) {
    const decoder = new TextDecoder();
    const reader = stream.getReader();

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const text = decoder.decode(value);
        const lines = text.split("\n");

        for (const line of lines) {
          if (line.trim()) {
            this.logBuffer.push(line);

            if (this.logBuffer.length > this.MAX_LOG_LINES) {
              this.logBuffer.shift();
            }
          }
        }
      }
    } catch (e) {
      console.warn(`Log capture stopped: ${e}`);
    } finally {
      reader.releaseLock();
    }

    this.subprocess = null;
  }

  async stopServer(): AsyncEmptyFallible {
    if (this.subprocess === null) {
      return err("Server is not running");
    }

    try {
      this.subprocess.kill("SIGINT");

      const exitCode = await Promise.race([
        this.subprocess.exited,
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("Timeout")), this.stopTimeoutMs)
        ),
      ]);

      this.logBuffer = [];
      this.subprocess = null;
      this.streamableOutput = null;

      return success();
    } catch (e) {
      return err(`Failed to stop server: ${e}`);
    }
  }

  async restartServer(port?: number): AsyncEmptyFallible {
    if (this.subprocess === null) {
      return err("Server is not running");
    }

    const [, stopErr] = await this.stopServer();
    if (stopErr) {
      return err(`Failed to stop server: ${stopErr}`);
    }

    await new Promise((resolve) => setTimeout(resolve, 1000));

    const [, startErr] = this.startServer(port);
    if (startErr) {
      return err(`Failed to start server: ${startErr}`);
    }

    return success();
  }

  streamLogs(): ReadableStream<Uint8Array> | null {
    return this.streamableOutput;
  }

  getPortInfo(): { localPort: number; proxies: { localPort: number; remotePort: number; remoteAddress: string }[] } {
    const [config] = readConfig(this.fs, ".");
    const localPort = config?.localServerPort ?? 25565;
    const proxies = config?.proxies ?? [];
    return { localPort, proxies };
  }

  getLogs(n: number): string[] {
    if (n <= 0) {
      return [];
    }

    if (n >= this.logBuffer.length) {
      return [...this.logBuffer];
    }

    return this.logBuffer.slice(-n);
  }

  async sendCommand(line: string): AsyncEmptyFallible {
    if (this.subprocess === null) {
      return err("Server is not running");
    }

    try {
      const writer = this.subprocess.stdin.getWriter();
      await writer.write(new TextEncoder().encode(`${line}\n`));
      writer.releaseLock();
      return success();
    } catch (e) {
      return err(`Failed to send command: ${e}`);
    }
  }
}




