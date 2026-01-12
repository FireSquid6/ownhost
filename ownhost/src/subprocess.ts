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

    const stdin = new WritableStream<Uint8Array>({
      write(data) {
        if (proc.stdin) {
          proc.stdin.write(data);
        } else {
          throw new Error("Tried to write to a non-piped stdin");
        }
      }
    });

    return {
      stdin: stdin,
      // these can just be used as readable streams
      stdout: proc.stdout as ReadableStream<Uint8Array>,
      stderr: proc.stderr as ReadableStream<Uint8Array>,
      exited: proc.exited,
      pid: proc.pid,
      // Bind kill to maintain correct 'this' context
      kill: (signal?: number | NodeJS.Signals) => proc.kill(signal),
    };
  }
}

