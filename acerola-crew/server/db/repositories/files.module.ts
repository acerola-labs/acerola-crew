// Postgres implementation of the file registry (storage.files).
import { eq, sql } from 'drizzle-orm';
import type { FilePurpose, FileRecord, FileRegistry } from '../../storage/file-store.module';
import type { Db } from '../client.util';
import { files } from '../schema/all-tables.module';

const toRecord = (r: typeof files.$inferSelect): FileRecord => ({ id: r.id, objectKey: r.objectKey, purpose: r.purpose as FilePurpose, contentType: r.contentType, sizeBytes: r.sizeBytes, sha256: r.sha256 });

export class PgFileRegistry implements FileRegistry {
  constructor(private readonly db: Db) {}

  async upsert(file: Omit<FileRecord, 'id'>): Promise<FileRecord> {
    const [row] = await this.db
      .insert(files)
      .values(file)
      .onConflictDoUpdate({ target: files.objectKey, set: { purpose: sql`excluded.purpose`, contentType: sql`excluded.content_type`, sizeBytes: sql`excluded.size_bytes`, sha256: sql`excluded.sha256` } })
      .returning();
    return toRecord(row);
  }

  async get(id: string): Promise<FileRecord | null> {
    const [row] = await this.db.select().from(files).where(eq(files.id, id));
    return row ? toRecord(row) : null;
  }

  async getByKey(objectKey: string): Promise<FileRecord | null> {
    const [row] = await this.db.select().from(files).where(eq(files.objectKey, objectKey));
    return row ? toRecord(row) : null;
  }

  async delete(id: string): Promise<void> {
    await this.db.delete(files).where(eq(files.id, id));
  }
}
