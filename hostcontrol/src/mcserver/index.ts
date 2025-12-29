import { z } from "zod";
import { docker } from "./docker";


export const runFileSchema = z.object({
  id: z.string(),
  command: z.string(),
  ports: z.array(z.number()),
  image: z.string(),
});

export type RunFile = z.infer<typeof runFileSchema>;



export function startServer(runfile: RunFile, directory: string) {
  // TODO - get ports that can be used 
  // TODo - based on the id, forward to the correct reverse proxy port for each port

  docker.container.create({
    // container: the container needed
    // open all ports
    // name server-{id}

  })
}
