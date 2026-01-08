import type { Subprocess } from "bun";

export interface ProcessResult {
  stdout: string;
  stderr: string;
  exitCode: number;
  success: boolean;
}

export interface ProcessOptions {
  cwd?: string;
  env?: Record<string, string>;
  stdin?: "pipe" | "inherit" | null;
  stdout?: "pipe" | "inherit";
  stderr?: "pipe" | "inherit";
}

export interface RunningProcess {
  pid: number;
  stdout: ReadableStream<Uint8Array> | null;
  stderr: ReadableStream<Uint8Array> | null;
  stdin: WritableStream<Uint8Array> | null;
  kill(signal?: number): void;
  wait(): Promise<ProcessResult>;
}

export interface SubprocessRunner {
  run(command: string[], options?: ProcessOptions): Promise<ProcessResult>;
  spawn(command: string[], options?: ProcessOptions): RunningProcess;
  shell(command: string, options?: ProcessOptions): Promise<ProcessResult>;
}

class BunRunningProcess implements RunningProcess {
  constructor(private subprocess: Subprocess) {}

  get pid(): number {
    return this.subprocess.pid;
  }

  get stdout(): ReadableStream<Uint8Array> | null {
    return this.subprocess.stdout ?? null;
  }

  get stderr(): ReadableStream<Uint8Array> | null {
    return this.subprocess.stderr ?? null;
  }

  get stdin(): WritableStream<Uint8Array> | null {
    return this.subprocess.stdin ?? null;
  }

  kill(signal?: number): void {
    this.subprocess.kill(signal);
  }

  async wait(): Promise<ProcessResult> {
    const exitCode = await this.subprocess.exited;

    let stdout = "";
    let stderr = "";

    if (this.subprocess.stdout) {
      stdout = await new Response(this.subprocess.stdout).text();
    }

    if (this.subprocess.stderr) {
      stderr = await new Response(this.subprocess.stderr).text();
    }

    return {
      stdout,
      stderr,
      exitCode,
      success: exitCode === 0,
    };
  }
}

export class BunSubprocessRunner implements SubprocessRunner {
  async run(command: string[], options?: ProcessOptions): Promise<ProcessResult> {
    const proc = Bun.spawn(command, {
      cwd: options?.cwd,
      env: options?.env,
      stdin: options?.stdin,
      stdout: options?.stdout ?? "pipe",
      stderr: options?.stderr ?? "pipe",
    });

    const exitCode = await proc.exited;

    let stdout = "";
    let stderr = "";

    if (proc.stdout) {
      stdout = await new Response(proc.stdout).text();
    }

    if (proc.stderr) {
      stderr = await new Response(proc.stderr).text();
    }

    return {
      stdout,
      stderr,
      exitCode,
      success: exitCode === 0,
    };
  }

  spawn(command: string[], options?: ProcessOptions): RunningProcess {
    const proc = Bun.spawn(command, {
      cwd: options?.cwd,
      env: options?.env,
      stdin: options?.stdin,
      stdout: options?.stdout ?? "pipe",
      stderr: options?.stderr ?? "pipe",
    });

    return new BunRunningProcess(proc);
  }

  async shell(command: string, options?: ProcessOptions): Promise<ProcessResult> {
    const proc = Bun.spawn(["sh", "-c", command], {
      cwd: options?.cwd,
      env: options?.env,
      stdin: options?.stdin,
      stdout: options?.stdout ?? "pipe",
      stderr: options?.stderr ?? "pipe",
    });

    const exitCode = await proc.exited;

    let stdout = "";
    let stderr = "";

    if (proc.stdout) {
      stdout = await new Response(proc.stdout).text();
    }

    if (proc.stderr) {
      stderr = await new Response(proc.stderr).text();
    }

    return {
      stdout,
      stderr,
      exitCode,
      success: exitCode === 0,
    };
  }
}

export const subprocess: SubprocessRunner = new BunSubprocessRunner();
