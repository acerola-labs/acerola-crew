// Database schemas (Postgres namespaces). Every table lives in one of them and is exported from here so that
// drizzle-kit sees it. The schema names and what they hold are documented in the migrations (COMMENT ON SCHEMA).
import { pgSchema } from 'drizzle-orm/pg-core';

/** Core data the app owns: engines, accounts, rooms, characters and saved styles. */
export const app = pgSchema('app');

/** Time-based records: daily statistics and the office timeline. */
export const history = pgSchema('history');

/** Metadata for files kept in the S3-compatible object store. */
export const storage = pgSchema('storage');
