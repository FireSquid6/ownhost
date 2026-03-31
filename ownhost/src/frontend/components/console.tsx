import { useState, useRef, useEffect } from "react";
import { Play, Square, RotateCw } from "lucide-react";
import type { LogEntry, ServerStatus } from "../lib/types";
import { useStartServer, useStopServer, useRestartServer, useSendCommand } from "../lib/queries";

interface ConsoleWindowProps {
  logs: LogEntry[];
}

export function ConsoleWindow({ logs }: ConsoleWindowProps) {
  const consoleRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (consoleRef.current) {
      consoleRef.current.scrollTop = consoleRef.current.scrollHeight;
    }
  }, [logs]);

  const getLevelColor = (level: LogEntry["level"]) => {
    switch (level) {
      case "ERROR":
        return "text-error";
      case "WARN":
        return "text-warning";
      case "DEBUG":
        return "text-base-content/60";
      default:
        return "text-base-content";
    }
  };

  return (
    <div
      ref={consoleRef}
      className="bg-base-300 p-4 font-mono text-sm overflow-y-auto flex-1 min-h-[400px] md:min-h-0"
    >
      {logs.length === 0 ? (
        <div className="text-base-content/60">No logs available. Start the server to see logs.</div>
      ) : (
        logs.map((log, index) => (
          <div key={index} className={getLevelColor(log.level)}>
            <span className="text-base-content/50">[{new Date(log.timestamp).toLocaleTimeString()}]</span>{" "}
            <span className="text-base-content/70">[{log.level}]</span> {log.message}
          </div>
        ))
      )}
    </div>
  );
}

interface CommandInputProps {
  serverName: string;
  disabled?: boolean;
}

export function CommandInput({ serverName, disabled = false }: CommandInputProps) {
  const [command, setCommand] = useState("");
  const [sendCommand, { loading }] = useSendCommand();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!command.trim() || disabled) return;
    sendCommand({ name: serverName, command: command.trim() });
    setCommand("");
  };

  return (
    <form onSubmit={handleSubmit} className="flex gap-2 p-4 bg-base-200 flex-shrink-0">
      <input
        type="text"
        placeholder={disabled ? "Server must be running to send commands" : "Enter command..."}
        className="input input-bordered flex-1 font-mono text-sm"
        value={command}
        onChange={(e) => setCommand(e.target.value)}
        disabled={disabled || loading}
      />
      <button
        type="submit"
        className="btn btn-primary btn-sm sm:btn-md"
        disabled={disabled || !command.trim() || loading}
      >
        Send
      </button>
    </form>
  );
}

interface ServerControlButtonProps {
  serverName: string;
  status: ServerStatus;
}

export function ServerControlButton({ serverName, status }: ServerControlButtonProps) {
  const [startServer, { loading: startLoading }] = useStartServer();
  const [stopServer, { loading: stopLoading }] = useStopServer();
  const [restartServer, { loading: restartLoading }] = useRestartServer();

  const isPending = status === "pending";
  const isRunning = status === "started";

  if (isPending) {
    return (
      <button className="btn btn-disabled" disabled>
        <RotateCw className="animate-spin" size={16} />
        Pending...
      </button>
    );
  }

  if (isRunning) {
    return (
      <div className="flex flex-col sm:flex-row gap-2">
        <button
          className="btn btn-warning btn-sm sm:btn-md"
          onClick={() => restartServer({ name: serverName })}
          disabled={restartLoading}
        >
          <RotateCw size={16} />
          <span className="hidden sm:inline">Restart</span>
        </button>
        <button
          className="btn btn-error btn-sm sm:btn-md"
          onClick={() => stopServer({ name: serverName })}
          disabled={stopLoading}
        >
          <Square size={16} />
          <span className="hidden sm:inline">Stop</span>
        </button>
      </div>
    );
  }

  return (
    <button
      className="btn btn-success btn-sm sm:btn-md"
      onClick={() => startServer({ name: serverName })}
      disabled={startLoading}
    >
      <Play size={16} />
      <span className="hidden sm:inline">Start</span>
    </button>
  );
}
