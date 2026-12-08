// Postgres implementation of the file registry (storage.files).
import { eq, sql } from 'drizzle-orm';
import type { FilePurpose, FileRecord, FileRegistry } from '../../storage/file-store.module';
import type { Db } from '../client.util';
import { files } from '../schema/all-tables.module';

const toRecord = (row: typeof files.$inferSelect): FileRecord => ({
  id: row.id,
  objectKey: row.objectKey,
  purpose: row.purpose as FilePurpose,
  contentType: row.contentType,
  sizeBytes: row.sizeBytes,
  sha256: row.sha256,
});

/** File registry backed by the files table: maps the uploaded files' records to and from rows. */
export class PgFileRegistry implements FileRegistry {
  constructor(private readonly database: Db) {}

  async upsert(file: Omit<FileRecord, 'id'>): Promise<FileRecord> {
    const [row] = await this.database
      .insert(files)
      .values(file)
      .onConflictDoUpdate({
        target: files.objectKey,
        set: {
          purpose: sql`excluded.purpose`,
          contentType: sql`excluded.content_type`,
          sizeBytes: sql`excluded.size_bytes`,
          sha256: sql`excluded.sha256`,
        },
      })
      .returning();
    return toRecord(row);
  }

  async get(id: string): Promise<FileRecord | null> {
    const [row] = await this.database.select().from(files).where(eq(files.id, id));
    return row ? toRecord(row) : null;
  }

  async getByKey(objectKey: string): Promise<FileRecord | null> {
    const [row] = await this.database.select().from(files).where(eq(files.objectKey, objectKey));
    return row ? toRecord(row) : null;
  }

  async delete(id: string): Promise<void> {
    await this.database.delete(files).where(eq(files.id, id));
  }
}
