import type { AsyncEmptyFallible, EmptyFallible } from "./fallible";
import type { FileSystem } from "./filesystem";
import { err, success } from "./fallible";
import { createJavaSymlink } from "./java";


export class MinecraftServer {
  private fs: FileSystem;
  private subprocess: Bun.Subprocess | null = null;
  private javaVersion: 8 | 16 | 17 | 21;

  constructor(filesystem: FileSystem, javaVersion: 8 | 16 | 17 | 21 = 21) {
    this.fs = filesystem;
    this.javaVersion = javaVersion;
  }

  async setupJava(javaInstallDir: string): AsyncEmptyFallible {
    const symlinkPath = this.fs.joinPath("./java");
    return await createJavaSymlink(
      this.javaVersion,
      javaInstallDir,
      symlinkPath
    );
  }

  verifyIntegrity(): EmptyFallible {
    // ensure that the java file exists
    if (!this.fs.exists("./java")) {
      return err("No java executable file");
    }

    if (!this.fs.exists("server.jar")) {
      return err("No server.jar file");
    }

    return success();
  }

  startServer(): EmptyFallible {
    if (this.subprocess !== null) {
      return err("Server is currently running");
    }
    
    this.subprocess = Bun.spawn(["./java", "-Xmx8G", "-jar", "server.jar", "nogui"]);

    return success();
  }

  streamLogs() {

  }

}




