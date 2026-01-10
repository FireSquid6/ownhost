export interface Subprocess {
  stdin: WritableStream<Uint8Array>;
  stdout: ReadableStream<Uint8Array>;
  stderr: ReadableStream<Uint8Array>;
  exited: Promise<number>;
  pid: number;
  kill: (code?: number | NodeJS.Signals) => void;
}

export interface SpawnOptions {
  stdin?: "pipe" | "inherit" | "ignore";
  stdout?: "pipe" | "inherit" | "ignore";
  stderr?: "pipe" | "inherit" | "ignore";
  cwd?: string;
  env?: Record<string, string>;
}

export interface SubprocessFactory {
  spawn(cmd: string[], options?: SpawnOptions): Subprocess;
}

export class BunSubprocessFactory implements SubprocessFactory {
  spawn(cmd: string[], options?: SpawnOptions): Subprocess {
    const proc = Bun.spawn(cmd, options);

    return {
      stdin: proc.stdin as unknown as WritableStream<Uint8Array>,
      stdout: proc.stdout as ReadableStream<Uint8Array>,
      stderr: proc.stderr as ReadableStream<Uint8Array>,
      exited: proc.exited,
      pid: proc.pid,
      kill: proc.kill,
    };
  }
}

const proc = Bun.spawn(["echo", "hello"], {
  stdin: "pipe"
})

