import { err, type EmptyFallible } from "./fallible";
import type { FileSystem } from "./filesystem";
import { z } from "zod";


const serverPortsEntry = z.object({
  localPort: z.number(),
  remotePort: z.number(),
  remoteAddress: z.string(),

})

const portMapSchema = z.record(z.string(), z.record(z.number(), z.number()))
export type PortMap = z.infer<typeof portMapSchema>;


