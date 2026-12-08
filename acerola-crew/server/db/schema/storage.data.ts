// Tables of the `storage` schema: the registry of the files kept in the S3-compatible object store (Garage). The bytes live
// in the bucket; the database knows what each object is, how big and who it is for. Column documentation lives in the
// migration (COMMENT ON), next to the DDL.
import { sql } from 'drizzle-orm';
import { bigint, check, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { storage } from './namespaces.data';

/** The storage.files table: one row per file kept in the object store, with its purpose, size and hash. */
export const files = storage.table(
  'files',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Name of the object in the bucket; unique. */
    objectKey: text('object_key').notNull().unique(),
    /** What the file is for, so a cleanup can tell what to keep: 'brand' or 'engine-icon'. */
    purpose: text('purpose').notNull(),
    contentType: text('content_type').notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
    /** SHA-256 of the bytes (hex): changes when the file does, so a URL can carry it to refresh caches. */
    sha256: text('sha256').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('files_purpose_valid', sql`${table.purpose} in ('brand', 'engine-icon')`),
    check('files_size_positive', sql`${table.sizeBytes} > 0`),
  ],
);
