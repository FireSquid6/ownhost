export type ServerStatus = "started" | "stopped" | "pending";

export interface ServerAddress {
  localPort: number;
  remoteAddress?: string;
  remotePort?: number;
}

export interface ServerDetails {
  name: string;
  status: ServerStatus;
  addresses: ServerAddress[];
  version: string;
  ram: {
    used: string;
    allocated: string;
    usedBytes: number;
    allocatedBytes: number;
  };
  disk: {
    used: string;
    usedBytes: number;
  };
  cpu: {
    percent: number;
  };
  players: {
    current: number;
    max: number;
  };
}

export interface LogEntry {
  timestamp: string;
  level: "INFO" | "WARN" | "ERROR" | "DEBUG";
  message: string;
}
