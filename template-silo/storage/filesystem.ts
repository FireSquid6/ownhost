import path from "path";
import type { ZipStorage } from ".";


export class FilesystemStorage implements ZipStorage {
  private rootFilepath: string;
  constructor(rootFilepath: string) {
    this.rootFilepath = rootFilepath;
  }
  
  private pathFromId(id: string) {
    return path.join(this.rootFilepath, `${id}.zip`);
  }

  exists(id: string): Promise<boolean> {
    return Bun.file(this.pathFromId(id)).exists();
  } 
  async storeZip(originalFilepath: string, id: string): Promise<void> {
    const originalFile = Bun.file(originalFilepath);

    if (!await originalFile.exists()) {
      throw new Error("Must store a zip file that exists");
    }

    const newFile = Bun.file(this.pathFromId(id));
    await Bun.write(newFile, originalFile);
  }
  async getStream(id: string): Promise<ReadableStream | null> {
    const file = Bun.file(this.pathFromId(id));

    if (!await file.exists()) {
      return null;
    }
    
    const stream = file.stream();
    return stream;
  }
}
