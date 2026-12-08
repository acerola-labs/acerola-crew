// Test helper: a throwaway Postgres database, migrated and dropped around a `describe`. Needs CREW_TEST_DATABASE_URL (a
// connection to any database of a Postgres server that may create databases; see .config/docker/compose.dev.yml). Each
// call gets its own database, so test files never touch real data and can run in parallel.
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll } from 'vitest';
import { createDatabase, type Database } from './client.util';
import { runMigrations } from './migrate.util';

/** Connection URL of the admin database (from CREW_TEST_DATABASE_URL), used to create the throwaway databases. */
export const adminUrl = process.env.CREW_TEST_DATABASE_URL;

/**
 * CREATE DATABASE copies a template and Postgres lets only one session do that at a time ("source database is being
 * accessed by other users", code 55006): test files run in parallel, so they take turns.
 */
async function createDatabaseWithRetry(admin: pg.Pool, name: string): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      await admin.query(`create database ${name}`);
      return;
    } catch (err) {
      if ((err as { code?: string }).code !== '55006' || attempt >= 50) throw err;
      await new Promise((resolve) => setTimeout(resolve, 100 + Math.random() * 200));
    }
  }
}

/** Call inside a `describe`: the returned handle works once `beforeAll` has run, so use it only inside tests and hooks. */
export function throwawayDatabase(): Database {
  const name = `crew_test_${randomBytes(4).toString('hex')}`;
  let admin: pg.Pool;
  let database: Database;

  beforeAll(async () => {
    admin = new pg.Pool({ connectionString: adminUrl, max: 1 });
    await createDatabaseWithRetry(admin, name);
    const url = new URL(adminUrl!);
    url.pathname = `/${name}`;
    database = createDatabase(url.toString());
    await runMigrations(database.pool);
  }, 60_000); // creating the database and running every migration is slow when the whole suite competes for the CPU (hook limit: 10 s)

  afterAll(async () => {
    await database?.close();
    await admin?.query(`drop database if exists ${name} with (force)`);
    await admin?.end();
  });

  return new Proxy({} as Database, { get: (_target, key) => database[key as keyof Database] });
}
