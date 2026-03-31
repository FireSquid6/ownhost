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

const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const INITIAL_SERVERS: Record<string, ServerDetails> = {
  survival: {
    name: "survival",
    status: "started",
    addresses: [
      { localPort: 25565 },
      { localPort: 25575, remoteAddress: "play.example.com", remotePort: 25565 }
    ],
    version: "Paper 1.20.4",
    ram: {
      used: "2.8 GB",
      allocated: "4 GB",
      usedBytes: 3006477107,
      allocatedBytes: 4294967296
    },
    disk: {
      used: "1.8 GB",
      usedBytes: 1932735283
    },
    cpu: { percent: 45 },
    players: { current: 12, max: 20 }
  },
  creative: {
    name: "creative",
    status: "stopped",
    addresses: [{ localPort: 25566 }],
    version: "Vanilla 1.19.2",
    ram: {
      used: "0 GB",
      allocated: "2 GB",
      usedBytes: 0,
      allocatedBytes: 2147483648
    },
    disk: {
      used: "856 MB",
      usedBytes: 897581056
    },
    cpu: { percent: 0 },
    players: { current: 0, max: 10 }
  },
  skyblock: {
    name: "skyblock",
    status: "pending",
    addresses: [{ localPort: 25567 }],
    version: "Spigot 1.20.1",
    ram: {
      used: "1.2 GB",
      allocated: "3 GB",
      usedBytes: 1288490188,
      allocatedBytes: 3221225472
    },
    disk: {
      used: "1.1 GB",
      usedBytes: 1181116006
    },
    cpu: { percent: 15 },
    players: { current: 0, max: 50 }
  },
  prison: {
    name: "prison",
    status: "started",
    addresses: [
      { localPort: 25568 },
      { localPort: 25578, remoteAddress: "prison.mc.example.com", remotePort: 25565 },
      { localPort: 25588, remoteAddress: "alt.mc.example.com", remotePort: 25565 }
    ],
    version: "Paper 1.19.4",
    ram: {
      used: "3.2 GB",
      allocated: "6 GB",
      usedBytes: 3435973836,
      allocatedBytes: 6442450944
    },
    disk: {
      used: "2.4 GB",
      usedBytes: 2576980377
    },
    cpu: { percent: 62 },
    players: { current: 24, max: 100 }
  },
  minigames: {
    name: "minigames",
    status: "stopped",
    addresses: [{ localPort: 25569 }],
    version: "Velocity 3.2.0",
    ram: {
      used: "0 GB",
      allocated: "1 GB",
      usedBytes: 0,
      allocatedBytes: 1073741824
    },
    disk: {
      used: "456 MB",
      usedBytes: 478150656
    },
    cpu: { percent: 0 },
    players: { current: 0, max: 200 }
  }
};

const mockServers: Record<string, ServerDetails> = { ...INITIAL_SERVERS };

const SAMPLE_LOG_TEMPLATES = [
  { level: "INFO" as const, message: "Starting minecraft server version {version}" },
  { level: "INFO" as const, message: "Loading properties" },
  { level: "INFO" as const, message: "Preparing level 'world'" },
  { level: "WARN" as const, message: "Can't keep up! Is the server overloaded?" },
  { level: "INFO" as const, message: "Done ({time}s)! For help, type 'help'" },
  { level: "INFO" as const, message: "{player} joined the game" },
  { level: "INFO" as const, message: "{player} left the game" },
  { level: "INFO" as const, message: "Saving chunks for level 'world'" },
  { level: "ERROR" as const, message: "Could not pass event PlayerJoinEvent" },
  { level: "DEBUG" as const, message: "Tick took {ms}ms" }
];

const PLAYER_NAMES = ["Steve", "Alex", "Notch", "Herobrine", "Player123", "MineBuilder", "CraftMaster", "RedstoneGenius"];

function generateLogs(serverName: string, count: number): LogEntry[] {
  const logs: LogEntry[] = [];
  const baseTime = Date.now() - (count * 5000);

  for (let i = 0; i < count; i++) {
    const template = SAMPLE_LOG_TEMPLATES[Math.floor(Math.random() * SAMPLE_LOG_TEMPLATES.length)]!;
    let message = template.message
      .replace("{version}", mockServers[serverName]?.version || "1.20.4")
      .replace("{time}", (Math.random() * 10 + 5).toFixed(1))
      .replace("{player}", PLAYER_NAMES[Math.floor(Math.random() * PLAYER_NAMES.length)]!)
      .replace("{ms}", Math.floor(Math.random() * 100 + 10).toString());

    logs.push({
      timestamp: new Date(baseTime + i * 5000).toISOString(),
      level: template.level,
      message
    });
  }

  return logs;
}

const serverLogs: Record<string, LogEntry[]> = {};
Object.keys(mockServers).forEach(name => {
  serverLogs[name] = generateLogs(name, 50);
});

export async function fetchServers(): Promise<string[]> {
  await delay(200);
  return Object.keys(mockServers);
}

export async function fetchServerDetails(name: string): Promise<ServerDetails | null> {
  await delay(300);
  return mockServers[name] || null;
}

export async function fetchAllServerDetails(): Promise<ServerDetails[]> {
  await delay(300);
  return Object.values(mockServers);
}

export async function fetchTemplates(): Promise<string[]> {
  await delay(150);
  return [
    "vanilla-1.20.4",
    "paper-1.20.4",
    "spigot-1.20.1",
    "fabric-1.20.4",
    "forge-1.20.1",
    "velocity-3.2.0"
  ];
}

export async function createServer(name: string, template: string): Promise<{ success: boolean; error?: string }> {
  await delay(500);

  if (mockServers[name]) {
    return { success: false, error: "Server already exists" };
  }

  const newServer: ServerDetails = {
    name,
    status: "stopped",
    addresses: [{ localPort: 25565 + Object.keys(mockServers).length }],
    version: template,
    ram: {
      used: "0 GB",
      allocated: "4 GB",
      usedBytes: 0,
      allocatedBytes: 4294967296
    },
    disk: {
      used: "0 MB",
      usedBytes: 0
    },
    cpu: { percent: 0 },
    players: { current: 0, max: 20 }
  };

  mockServers[name] = newServer;
  serverLogs[name] = [];

  return { success: true };
}

export async function deleteServer(name: string): Promise<{ success: boolean; error?: string }> {
  await delay(400);

  if (!mockServers[name]) {
    return { success: false, error: "Server not found" };
  }

  delete mockServers[name];
  delete serverLogs[name];

  return { success: true };
}

export async function startServer(name: string): Promise<{ success: boolean; error?: string }> {
  await delay(400);

  const server = mockServers[name];
  if (!server) {
    return { success: false, error: "Server not found" };
  }

  if (server.status === "started") {
    return { success: false, error: "Server is already running" };
  }

  server.status = "pending";

  setTimeout(() => {
    server.status = "started";
    server.ram.used = `${(Math.random() * 2 + 1).toFixed(1)} GB`;
    server.ram.usedBytes = Math.floor((Math.random() * 2 + 1) * 1073741824);
    server.cpu.percent = Math.floor(Math.random() * 50 + 20);

    const startLog: LogEntry = {
      timestamp: new Date().toISOString(),
      level: "INFO",
      message: `Starting minecraft server version ${server.version}`
    };
    serverLogs[name] = [...(serverLogs[name] ?? []), startLog];
  }, 2000);

  return { success: true };
}

export async function stopServer(name: string): Promise<{ success: boolean; error?: string }> {
  await delay(400);

  const server = mockServers[name];
  if (!server) {
    return { success: false, error: "Server not found" };
  }

  if (server.status === "stopped") {
    return { success: false, error: "Server is not running" };
  }

  server.status = "pending";

  setTimeout(() => {
    server.status = "stopped";
    server.ram.used = "0 GB";
    server.ram.usedBytes = 0;
    server.cpu.percent = 0;
    server.players.current = 0;

    const stopLog: LogEntry = {
      timestamp: new Date().toISOString(),
      level: "INFO",
      message: "Stopping server"
    };
    serverLogs[name] = [...(serverLogs[name] ?? []), stopLog];
  }, 2000);

  return { success: true };
}

export async function restartServer(name: string): Promise<{ success: boolean; error?: string }> {
  await delay(600);

  const server = mockServers[name];
  if (!server) {
    return { success: false, error: "Server not found" };
  }

  const wasStarted = server.status === "started";
  if (!wasStarted) {
    return { success: false, error: "Server is not running" };
  }

  server.status = "pending";

  setTimeout(() => {
    server.status = "started";

    const restartLog: LogEntry = {
      timestamp: new Date().toISOString(),
      level: "INFO",
      message: "Server restarted"
    };
    serverLogs[name] = [...(serverLogs[name] ?? []), restartLog];
  }, 3000);

  return { success: true };
}

export async function sendCommand(name: string, command: string): Promise<{ success: boolean; error?: string }> {
  await delay(100);

  const server = mockServers[name];
  if (!server) {
    return { success: false, error: "Server not found" };
  }

  if (server.status !== "started") {
    return { success: false, error: "Server is not running" };
  }

  const commandLog: LogEntry = {
    timestamp: new Date().toISOString(),
    level: "INFO",
    message: `> ${command}`
  };

  const responseLog: LogEntry = {
    timestamp: new Date().toISOString(),
    level: "INFO",
    message: `Command executed: ${command}`
  };

  serverLogs[name] = [...(serverLogs[name] ?? []), commandLog, responseLog];

  return { success: true };
}

export async function fetchLogs(name: string, lines: number = 100): Promise<LogEntry[]> {
  await delay(200);

  const logs = serverLogs[name] || [];
  return logs.slice(-lines);
}

export function createLogStream(name: string): EventSource | null {
  if (!mockServers[name]) {
    return null;
  }

  return null;
}

let logStreamIntervals: Record<string, number> = {};

export function subscribeToLogs(name: string, callback: (log: LogEntry) => void): () => void {
  const server = mockServers[name];
  if (!server || server.status !== "started") {
    return () => {};
  }

  const interval = setInterval(() => {
    if (mockServers[name]?.status === "started") {
      const newLog = generateLogs(name, 1)[0]!;
      newLog.timestamp = new Date().toISOString();
      serverLogs[name] = [...(serverLogs[name] ?? []), newLog];
      callback(newLog);
    }
  }, Math.random() * 3000 + 2000) as unknown as number;

  logStreamIntervals[name] = interval;

  return () => {
    clearInterval(interval);
    delete logStreamIntervals[name];
  };
}
