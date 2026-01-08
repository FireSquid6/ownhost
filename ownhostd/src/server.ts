import type { AsyncEmptyFallible, EmptyFallible } from "./fallible";
import type { FileSystem } from "./filesystem";
import { err, success } from "./fallible";


export class MinecraftServer {
  private fs: FileSystem;

  constructor(filesystem: FileSystem) {
    this.fs = filesystem;
  }

  verifyIntegrity(): EmptyFallible {
    // ensure that the java file exists
    if (!this.fs.exists("java")) {
      return err("No java executable file");
    }

    if (!this.fs.exists("server.jar")) {
      return err("No server.jar file");
    }

    return success();
  }

  startServer() {

  }

  streamLogs() {

  }

}




