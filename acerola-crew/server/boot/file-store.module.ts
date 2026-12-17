// Boot of the file store: the files the app owns (the brand, the engine icons) live in an S3-compatible bucket. Optional: without
// it, or while it is down, those features are off and the app runs with the default brand.
import type { ServerConfig } from '../config.util';
import type { Db } from '../db/client.util';
import { PgFileRegistry } from '../db/repositories/files.module';
import { errMsg, log } from '../log.module';
import { FileStore } from '../storage/file-store.module';
import { S3ObjectStore } from '../storage/object-store.module';

/** The object store and the file store on top of it; both absent when the store is off or not reachable. */
export interface FileStores {
  objectStore?: S3ObjectStore;
  fileStore?: FileStore;
}

/** Connects to the object store (when configured) and checks it; a failure only turns the file features off, with a warning. */
export async function connectFileStores(config: ServerConfig, database: Db): Promise<FileStores> {
  if (!config.s3) {
    if (config.s3Warning) log.warn(config.s3Warning);
    return {};
  }
  const candidate = new S3ObjectStore(config.s3);
  try {
    await candidate.check();
    return { objectStore: candidate, fileStore: new FileStore(candidate, new PgFileRegistry(database)) };
  } catch (err) {
    candidate.close();
    log.warn(
      `the file store (${config.s3.endpoint}, bucket ${config.s3.bucket}) is not reachable (${errMsg(err)}); the custom brand and the engine icons stay off.`,
    );
    return {};
  }
}
