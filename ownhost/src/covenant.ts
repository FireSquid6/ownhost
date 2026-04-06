import { declareCovenant, query, mutation, channel } from "@covenant-rpc/core";
import { z } from "zod";

export const covenant = declareCovenant({
  procedures: {
    getServers: query({
      input: z.null(),
      output: z.object({ servers: z.array(z.string()) }),
    }),
    getAllServerStatuses: query({
      input: z.null(),
      output: z.object({
        servers: z.array(
          z.object({
            name: z.string(),
            status: z.enum(["started", "stopped"]),
          })
        ),
      }),
    }),
    getRuntimes: query({
      input: z.null(),
      output: z.object({ runtimes: z.array(z.string()) }),
    }),
    getRuntimeDetails: query({
      input: z.null(),
      output: z.object({
        runtimes: z.array(
          z.object({
            name: z.string(),
            jarFileName: z.string(),
            javaVersion: z.union([
              z.literal(8),
              z.literal(16),
              z.literal(17),
              z.literal(21),
              z.literal(25),
            ]),
            defaultRam: z.string(),
          })
        ),
      }),
    }),
    deleteRuntime: mutation({
      input: z.object({ name: z.string() }),
      output: z.object({ success: z.boolean() }),
    }),
    startServer: mutation({
      input: z.object({ name: z.string() }),
      output: z.object({ success: z.boolean() }),
    }),
    stopServer: mutation({
      input: z.object({ name: z.string() }),
      output: z.object({ success: z.boolean() }),
    }),
    restartServer: mutation({
      input: z.object({ name: z.string() }),
      output: z.object({ success: z.boolean() }),
    }),
    sendCommand: mutation({
      input: z.object({ name: z.string(), command: z.string() }),
      output: z.object({ success: z.boolean() }),
    }),
    getLogs: query({
      input: z.object({ name: z.string(), lines: z.number().optional() }),
      output: z.object({ logs: z.array(z.string()) }),
    }),
    createServer: mutation({
      input: z.object({ name: z.string(), runtime: z.string() }),
      output: z.object({ success: z.boolean() }),
    }),
    deleteServer: mutation({
      input: z.object({ name: z.string() }),
      output: z.object({ success: z.boolean() }),
    }),
    getServerStatus: query({
      input: z.object({ name: z.string() }),
      output: z.object({
        status: z.enum(["started", "stopped"]),
        localPort: z.number(),
        proxies: z.array(z.object({
          localPort: z.number(),
          remotePort: z.number(),
          remoteAddress: z.string(),
        })),
      }),
    }),
    getProperty: query({
      input: z.object({ name: z.string(), key: z.string() }),
      output: z.object({ value: z.string().optional() }),
    }),
    setProperty: mutation({
      input: z.object({
        name: z.string(),
        key: z.string(),
        value: z.string(),
        comment: z.string().optional(),
      }),
      output: z.object({ success: z.boolean() }),
    }),
  },
  channels: {
    serverLogs: channel({
      clientMessage: z.object({ type: z.literal("ping") }),
      serverMessage: z.object({ log: z.string() }),
      connectionRequest: z.object({}),
      connectionContext: z.object({ serverName: z.string() }),
      params: ["serverName"],
    }),
  },
});
