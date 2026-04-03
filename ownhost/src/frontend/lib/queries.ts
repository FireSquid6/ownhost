import { covenantClient } from "./covenant-client";
import type { ServerDetails, LogEntry } from "./types";

export function useServers() {
  const { data, loading } = covenantClient.useListenedQuery("getServers", null, true);
  return { data: data?.servers, loading };
}

export function useServerDetails(name: string) {
  const { data, loading } = covenantClient.useListenedQuery("getServerStatus", { name }, true);
  const details: ServerDetails = { ...minimalServerDetails(name), status: data?.status ?? "stopped" };
  return { data: details, loading };
}

export function useAllServerDetails() {
  const { data, loading } = covenantClient.useListenedQuery("getAllServerStatuses", null, true);
  const servers: ServerDetails[] = (data?.servers ?? []).map(({ name, status }) => ({
    ...minimalServerDetails(name),
    status,
  }));
  return { data: servers, loading };
}

export function useRuntimes() {
  const { data, loading } = covenantClient.useListenedQuery("getRuntimes", null, true);
  return { data: data?.runtimes, loading };
}

export function useRuntimeDetails() {
  const { data, loading, error } = covenantClient.useListenedQuery("getRuntimeDetails", null, true);
  console.log("Got runtimes: ");
  console.log(loading);
  console.log(data);
  console.log(error);
  return { data: data?.runtimes, loading };
}

export function useLogs(name: string, lines: number = 100) {
  const { data, loading } = covenantClient.useQuery("getLogs", { name, lines });
  const logs: LogEntry[] = (data?.logs ?? []).map((message) => ({
    timestamp: new Date().toISOString(),
    level: "INFO" as const,
    message,
  }));
  return { data: logs, loading };
}

export function useStartServer() {
  return covenantClient.useMutation("startServer");
}

export function useStopServer() {
  return covenantClient.useMutation("stopServer");
}

export function useRestartServer() {
  return covenantClient.useMutation("restartServer");
}

export function useSendCommand() {
  return covenantClient.useMutation("sendCommand");
}

export function useCreateServer() {
  return covenantClient.useMutation("createServer");
}

export function useDeleteServer() {
  return covenantClient.useMutation("deleteServer");
}

export function useDeleteRuntime() {
  return covenantClient.useMutation("deleteRuntime");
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
