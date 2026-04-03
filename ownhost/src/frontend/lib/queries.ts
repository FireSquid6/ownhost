import { useEffect } from "react";
import { covenantClient } from "./covenant-client";
import { usePushError } from "./error-context";
import type { ServerDetails, LogEntry } from "./types";

export function useServers() {
  const pushError = usePushError();
  const { data, loading, error } = covenantClient.useListenedQuery("getServers", null, true);
  useEffect(() => { if (error) pushError(error.message); }, [error]);
  return { data: data?.servers, loading };
}

export function useServerDetails(name: string) {
  const pushError = usePushError();
  const { data, loading, error } = covenantClient.useListenedQuery("getServerStatus", { name }, true);
  useEffect(() => { if (error) pushError(error.message); }, [error]);
  const details: ServerDetails = { ...minimalServerDetails(name), status: data?.status ?? "stopped" };
  return { data: details, loading };
}

export function useAllServerDetails() {
  const pushError = usePushError();
  const { data, loading, error } = covenantClient.useListenedQuery("getAllServerStatuses", null, true);
  useEffect(() => { if (error) pushError(error.message); }, [error]);
  const servers: ServerDetails[] = (data?.servers ?? []).map(({ name, status }) => ({
    ...minimalServerDetails(name),
    status,
  }));
  return { data: servers, loading };
}

export function useRuntimes() {
  const pushError = usePushError();
  const { data, loading, error } = covenantClient.useListenedQuery("getRuntimes", null, true);
  useEffect(() => { if (error) pushError(error.message); }, [error]);
  return { data: data?.runtimes, loading };
}

export function useRuntimeDetails() {
  const pushError = usePushError();
  const { data, loading, error } = covenantClient.useListenedQuery("getRuntimeDetails", null, true);
  useEffect(() => { if (error) pushError(error.message); }, [error]);
  return { data: data?.runtimes, loading };
}

export function useLogs(name: string, lines: number = 100) {
  const pushError = usePushError();
  const { data, loading, error } = covenantClient.useQuery("getLogs", { name, lines });
  useEffect(() => { if (error) pushError(error.message); }, [error]);
  const logs: LogEntry[] = (data?.logs ?? []).map((message) => ({
    timestamp: new Date().toISOString(),
    level: "INFO" as const,
    message,
  }));
  return { data: logs, loading };
}

export function useStartServer() {
  const pushError = usePushError();
  return covenantClient.useMutation("startServer", {
    onError: (err) => pushError(err.message),
  });
}

export function useStopServer() {
  const pushError = usePushError();
  return covenantClient.useMutation("stopServer", {
    onError: (err) => pushError(err.message),
  });
}

export function useRestartServer() {
  const pushError = usePushError();
  return covenantClient.useMutation("restartServer", {
    onError: (err) => pushError(err.message),
  });
}

export function useSendCommand() {
  const pushError = usePushError();
  return covenantClient.useMutation("sendCommand", {
    onError: (err) => pushError(err.message),
  });
}

export function useCreateServer() {
  const pushError = usePushError();
  return covenantClient.useMutation("createServer", {
    onError: (err) => pushError(err.message),
  });
}

export function useDeleteServer() {
  const pushError = usePushError();
  return covenantClient.useMutation("deleteServer", {
    onError: (err) => pushError(err.message),
  });
}

export function useDeleteRuntime() {
  const pushError = usePushError();
  return covenantClient.useMutation("deleteRuntime", {
    onError: (err) => pushError(err.message),
  });
}

function minimalServerDetails(name: string): ServerDetails {
  return {
    name,
    status: "stopped",
    addresses: [],
    version: "Unknown",
    ram: { used: "N/A", allocated: "N/A", usedBytes: 0, allocatedBytes: 0 },
    disk: { used: "N/A", usedBytes: 0 },
    cpu: { percent: 0 },
    players: { current: 0, max: 0 },
  };
}
