// The files the app owns: the bytes go to the object store, and each one is registered in storage.files (what it is, its
// size and hash). `FileStore` keeps the two in step; callers use it, never the object store or the table directly.
import { createHash } from 'node:crypto';
import type { ObjectStore } from './object-store.module';

/** What a stored file is for: a custom brand image or an engine icon. */
export type FilePurpose = 'brand' | 'engine-icon';

/** One registered file: its row in storage.files, with its object key, type, size and hash. */
export interface FileRecord {
  id: string;
  objectKey: string;
  purpose: FilePurpose;
  contentType: string;
  sizeBytes: number;
  sha256: string;
}

/** The rows of storage.files. */
export interface FileRegistry {
  /** Creates the row, or updates the one with the same key (a replaced file keeps its id). */
  upsert(file: Omit<FileRecord, 'id'>): Promise<FileRecord>;
  get(id: string): Promise<FileRecord | null>;
  getByKey(objectKey: string): Promise<FileRecord | null>;
  delete(id: string): Promise<void>;
}

/** Registry that lives only in this process (tests). */
export class MemoryFileRegistry implements FileRegistry {
  readonly rows = new Map<string, FileRecord>();
  private seq = 0;

  async upsert(file: Omit<FileRecord, 'id'>): Promise<FileRecord> {
    const old = [...this.rows.values()].find((candidate) => candidate.objectKey === file.objectKey);
    const row: FileRecord = { id: old?.id ?? `00000000-0000-4000-8000-${String(++this.seq).padStart(12, '0')}`, ...file };
    this.rows.set(row.id, row);
    return { ...row };
  }

  async get(id: string): Promise<FileRecord | null> {
    const found = this.rows.get(id);
    return found ? { ...found } : null;
  }

  async getByKey(objectKey: string): Promise<FileRecord | null> {
    const found = [...this.rows.values()].find((candidate) => candidate.objectKey === objectKey);
    return found ? { ...found } : null;
  }

  async delete(id: string): Promise<void> {
    this.rows.delete(id);
  }
}

/** Stores and registers the files the app owns, keeping the object store and the registry in step. */
export class FileStore {
  constructor(
    private readonly objects: ObjectStore,
    private readonly registry: FileRegistry,
  ) {}

  /**
   * Stores the bytes under `objectKey` and registers them. The object goes first: if the row then fails, what is left is an
   * object nothing points to (harmless), never a row pointing at nothing.
   */
  async put(input: { objectKey: string; purpose: FilePurpose; contentType: string; body: Buffer }): Promise<FileRecord> {
    await this.objects.put(input.objectKey, input.body, input.contentType);
    return this.registry.upsert({
      objectKey: input.objectKey,
      purpose: input.purpose,
      contentType: input.contentType,
      sizeBytes: input.body.length,
      sha256: createHash('sha256').update(input.body).digest('hex'),
    });
  }

  async record(id: string): Promise<FileRecord | null> {
    return this.registry.get(id);
  }

  async recordByKey(objectKey: string): Promise<FileRecord | null> {
    return this.registry.getByKey(objectKey);
  }

  /** The bytes of a registered file, or null if the row or the object is gone. */
  async read(record: FileRecord): Promise<Buffer | null> {
    return (await this.objects.get(record.objectKey))?.body ?? null;
  }

  /** Deletes the row and then the object (an object left behind is harmless; a row left behind would point at nothing). */
  async remove(record: FileRecord): Promise<void> {
    await this.registry.delete(record.id);
    await this.objects.delete(record.objectKey);
  }
}
