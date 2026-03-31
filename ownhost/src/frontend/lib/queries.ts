import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type { ServerDetails, LogEntry } from "./mock-api";
import { covenantClient } from "./covenant-client";

export function useServers() {
  return useQuery({
    queryKey: ["servers"],
    queryFn: async () => {
      const result = await covenantClient.query("getServers", null);
      if (!result.success) throw new Error(result.error.message);
      return result.data.servers;
    },
  });
}

export function useServerDetails(name: string) {
  return useQuery({
    queryKey: ["servers", name],
    queryFn: async (): Promise<ServerDetails | null> => {
      const [serversResult, statusResult] = await Promise.all([
        covenantClient.query("getServers", null),
        covenantClient.query("getServerStatus", { name }),
      ]);
      if (!serversResult.success || !serversResult.data.servers.includes(name)) return null;
      const status = statusResult.success ? statusResult.data.status : "stopped";
      return { ...minimalServerDetails(name), status };
    },
    enabled: !!name,
  });
}

export function useAllServerDetails() {
  return useQuery({
    queryKey: ["servers", "all-details"],
    queryFn: async (): Promise<ServerDetails[]> => {
      const serversResult = await covenantClient.query("getServers", null);
      if (!serversResult.success) throw new Error(serversResult.error.message);
      const names = serversResult.data.servers;
      const statuses = await Promise.all(
        names.map((name) => covenantClient.query("getServerStatus", { name }))
      );
      return names.map((name, i) => {
        const statusResult = statuses[i];
        const status = statusResult?.success ? statusResult.data.status : "stopped";
        return { ...minimalServerDetails(name), status };
      });
    },
  });
}

export function useTemplates() {
  return useQuery({
    queryKey: ["templates"],
    queryFn: async () => {
      const result = await covenantClient.query("getTemplates", null);
      if (!result.success) throw new Error(result.error.message);
      return result.data.templates;
    },
  });
}

export function useLogs(name: string, lines: number = 100) {
  return useQuery({
    queryKey: ["logs", name, lines],
    queryFn: async (): Promise<LogEntry[]> => {
      const result = await covenantClient.query("getLogs", { name, lines });
      if (!result.success) throw new Error(result.error.message);
      return result.data.logs.map((message) => ({
        timestamp: new Date().toISOString(),
        level: "INFO" as const,
        message,
      }));
    },
    enabled: !!name,
  });
}

export function useCreateServer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ name, template }: { name: string; template: string }) => {
      const result = await covenantClient.mutate("createServer", { name, template });
      if (result.success) return { success: true as const };
      return { success: false as const, error: result.error.message };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["servers"] });
    },
  });
}

export function useDeleteServer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (name: string) => {
      const result = await covenantClient.mutate("deleteServer", { name });
      if (result.success) return { success: true as const };
      return { success: false as const, error: result.error.message };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["servers"] });
    },
  });
}

export function useStartServer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (name: string) => {
      const result = await covenantClient.mutate("startServer", { name });
      if (result.success) return { success: true as const };
      return { success: false as const, error: result.error.message };
    },
    onSuccess: (_, name) => {
      queryClient.invalidateQueries({ queryKey: ["servers", name] });
      queryClient.invalidateQueries({ queryKey: ["servers", "all-details"] });
    },
  });
}

export function useStopServer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (name: string) => {
      const result = await covenantClient.mutate("stopServer", { name });
      if (result.success) return { success: true as const };
      return { success: false as const, error: result.error.message };
    },
    onSuccess: (_, name) => {
      queryClient.invalidateQueries({ queryKey: ["servers", name] });
      queryClient.invalidateQueries({ queryKey: ["servers", "all-details"] });
    },
  });
}

export function useRestartServer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (name: string) => {
      const result = await covenantClient.mutate("restartServer", { name });
      if (result.success) return { success: true as const };
      return { success: false as const, error: result.error.message };
    },
    onSuccess: (_, name) => {
      queryClient.invalidateQueries({ queryKey: ["servers", name] });
      queryClient.invalidateQueries({ queryKey: ["servers", "all-details"] });
    },
  });
}

export function useSendCommand() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ name, command }: { name: string; command: string }) => {
      const result = await covenantClient.mutate("sendCommand", { name, command });
      if (result.success) return { success: true as const };
      return { success: false as const, error: result.error.message };
    },
    onSuccess: (_, { name }) => {
      queryClient.invalidateQueries({ queryKey: ["logs", name] });
    },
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
