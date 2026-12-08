// Applies the pending migrations (server/db/migrations) before the server starts listening.
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import type pg from 'pg';

/** Arbitrary constant for pg_advisory_lock: two instances booting together apply the migrations one at a time. */
const MIGRATION_LOCK_KEY = 7_340_001;

/** Next to this file when running from source, next to the bundle (dist/server) when built. */
export function migrationsFolder(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  for (const candidate of [join(here, 'migrations'), join(here, 'db', 'migrations')]) {
    if (existsSync(join(candidate, 'meta', '_journal.json'))) return candidate;
  }
  throw new Error(`database migrations folder not found near ${here}`);
}

/** Applies the pending migrations from `folder` under an advisory lock, so only one instance does it at a time. */
export async function runMigrations(pool: pg.Pool, folder: string = migrationsFolder()): Promise<void> {
  // The lock belongs to a connection, so migrate and unlock must use the very same one.
  const client = await pool.connect();
  try {
    await client.query('select pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);
    await migrate(drizzle(client), { migrationsFolder: folder });
  } finally {
    await client.query('select pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]).catch(() => undefined);
    client.release();
  }
}
