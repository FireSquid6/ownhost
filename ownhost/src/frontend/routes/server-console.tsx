import { useParams } from "react-router-dom";
import { useState, useEffect } from "react";
import { ConsoleWindow, CommandInput } from "../components/console";
import { useLogs, useServerDetails } from "../lib/queries";
import { covenantClient } from "../lib/covenant-client";
import { usePushError } from "../lib/error-context";
import type { LogEntry } from "../lib/types";

export function ServerConsole() {
  const { serverName } = useParams<{ serverName: string }>();
  const pushError = usePushError();
  const { data: initialLogs, loading } = useLogs(serverName || "", 100);
  const { data: server } = useServerDetails(serverName || "");
  const [logs, setLogs] = useState<LogEntry[]>([]);

  useEffect(() => {
    if (!loading && initialLogs) {
      setLogs(initialLogs);
    }
  }, [loading]);

  useEffect(() => {
    if (!serverName) return;

    let unsub: (() => void) | null = null;
    let cancelled = false;

    (async () => {
      const connectResult = await covenantClient.connect(
        "serverLogs",
        { serverName },
        {}
      );
      if (cancelled) return;
      if (!connectResult.success) {
        pushError(`Failed to connect to log stream: ${connectResult.error?.message ?? "unknown error"}`);
        return;
      }

      const token = connectResult.token;
      unsub = await covenantClient.subscribe(
        "serverLogs",
        { serverName },
        token,
        (msg) => {
          setLogs((prev) => [
            ...prev,
            {
              timestamp: new Date().toISOString(),
              level: "INFO" as const,
              message: msg.log,
            },
          ]);
        }
      );
    })();

    return () => {
      cancelled = true;
      unsub?.();
    };
  }, [serverName]);

  if (!serverName) {
    return <div className="p-4">No server selected</div>;
  }

  const isServerRunning = server?.status === "started";

  return (
    <div className="flex flex-col h-auto md:h-full">
      {loading ? (
        <div className="flex-1 flex items-center justify-center p-8">
          <span className="loading loading-spinner loading-lg"></span>
        </div>
      ) : (
        <>
          <ConsoleWindow logs={logs} />
          <CommandInput serverName={serverName} disabled={!isServerRunning} />
        </>
      )}
    </div>
  );
}
