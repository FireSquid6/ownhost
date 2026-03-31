

export interface ServerJarFile {
  url: string;
  minecraftVersion: string;
  runtimeVersion: string;
  javaVersion?: number;
}


export interface ServerRuntime {
  // not provied => get latest
  getJarFile(minecraftVersion: string, runtimeVersion?: string): Promise<ServerJarFile>;
  getAllJarFiles(): Promise<ServerJarFile[]>; 
}

