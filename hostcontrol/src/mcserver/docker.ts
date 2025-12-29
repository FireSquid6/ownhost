import { Docker } from "node-docker-api";


// TODO - is this socket right?
export const docker = new Docker({ socketPath: "/var/run/docker.sock" });
