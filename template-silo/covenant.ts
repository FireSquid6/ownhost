import { declareCovenant, query } from "@covenant-rpc/core";
import { z } from "zod";

export const remoteTemplateSchema = z.object({
  id: z.string(),
  runtime: z.string(),
  runtimeVersion: z.string(),
  minecraftVersion: z.string(),
  description: z.optional(z.string()),
  zipUrl: z.string(),
});



export type RemoteTemplate = z.infer<typeof remoteTemplateSchema>;


export const covenant = declareCovenant({
  procedures: {
    getAllTemplates: query({
      input: z.null(),
      output: z.array(remoteTemplateSchema),
    })
  },
  channels: {},
})
