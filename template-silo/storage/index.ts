

export interface ZipStorage {
  storeZip(filepath: string, id: string): Promise<void>; 
  getStream(id: string): Promise<ReadableStream | null>;
  exists(id: string): Promise<boolean>;
}
