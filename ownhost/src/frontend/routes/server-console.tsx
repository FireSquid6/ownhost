import { useParams } from "react-router-dom";
import { useState, useEffect } from "react";
import { ConsoleWindow, CommandInput } from "../components/console";
import { useLogs, useServerDetails } from "../lib/queries";
import { subscribeToLogs } from "../lib/mock-api";
import type { LogEntry } from "../lib/mock-api";

export function ServerConsole() {
  const { serverName } = useParams<{ serverName: string }>();
  const { data: initialLogs, isLoading } = useLogs(serverName || "", 100);
  const { data: server } = useServerDetails(serverName || "");
  const [logs, setLogs] = useState<LogEntry[]>([]);

  useEffect(() => {
    if (initialLogs) {
      setLogs(initialLogs);
    }
  }, [initialLogs]);

  useEffect(() => {
    if (!serverName || !server || server.status !== "started") {
      return;
    }

    const unsubscribe = subscribeToLogs(serverName, (newLog) => {
      setLogs((prev) => [...prev, newLog]);
    });

    return unsubscribe;
  }, [serverName, server?.status]);

  if (!serverName) {
    return <div className="p-4">No server selected</div>;
  }

  const isServerRunning = server?.status === "started";

  return (
    <div className="flex flex-col h-auto md:h-full">
      {isLoading ? (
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
