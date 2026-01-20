import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import * as api from "./mock-api";

export function useServers() {
  return useQuery({
    queryKey: ["servers"],
    queryFn: api.fetchServers,
  });
}

export function useServerDetails(name: string) {
  return useQuery({
    queryKey: ["servers", name],
    queryFn: () => api.fetchServerDetails(name),
    enabled: !!name,
  });
}

export function useAllServerDetails() {
  return useQuery({
    queryKey: ["servers", "all-details"],
    queryFn: api.fetchAllServerDetails,
  });
}

export function useTemplates() {
  return useQuery({
    queryKey: ["templates"],
    queryFn: api.fetchTemplates,
  });
}

export function useLogs(name: string, lines: number = 100) {
  return useQuery({
    queryKey: ["logs", name, lines],
    queryFn: () => api.fetchLogs(name, lines),
    enabled: !!name,
  });
}

export function useCreateServer() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ name, template }: { name: string; template: string }) =>
      api.createServer(name, template),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["servers"] });
    },
  });
}

export function useDeleteServer() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (name: string) => api.deleteServer(name),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["servers"] });
    },
  });
}

export function useStartServer() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (name: string) => api.startServer(name),
    onSuccess: (_, name) => {
      queryClient.invalidateQueries({ queryKey: ["servers", name] });
      queryClient.invalidateQueries({ queryKey: ["servers", "all-details"] });
    },
  });
}

export function useStopServer() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (name: string) => api.stopServer(name),
    onSuccess: (_, name) => {
      queryClient.invalidateQueries({ queryKey: ["servers", name] });
      queryClient.invalidateQueries({ queryKey: ["servers", "all-details"] });
    },
  });
}

export function useRestartServer() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (name: string) => api.restartServer(name),
    onSuccess: (_, name) => {
      queryClient.invalidateQueries({ queryKey: ["servers", name] });
      queryClient.invalidateQueries({ queryKey: ["servers", "all-details"] });
    },
  });
}

export function useSendCommand() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ name, command }: { name: string; command: string }) =>
      api.sendCommand(name, command),
    onSuccess: (_, { name }) => {
      queryClient.invalidateQueries({ queryKey: ["logs", name] });
    },
  });
}
