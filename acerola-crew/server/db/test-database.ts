// Test helper: a throwaway Postgres database, migrated and dropped around a `describe`. Needs CREW_TEST_DATABASE_URL (a
// connection to any database of a Postgres server that may create databases; see .config/docker/compose.dev.yml). Each
// call gets its own database, so test files never touch real data and can run in parallel.
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll } from 'vitest';
import { createDatabase, type Database } from './client';
import { runMigrations } from './migrate';

export const adminUrl = process.env.CREW_TEST_DATABASE_URL;

/** Call inside a `describe`: the returned handle works once `beforeAll` has run, so use it only inside tests and hooks. */
export function throwawayDatabase(): Database {
  const name = `crew_test_${randomBytes(4).toString('hex')}`;
  let admin: pg.Pool;
  let database: Database;

  beforeAll(async () => {
    admin = new pg.Pool({ connectionString: adminUrl, max: 1 });
    await admin.query(`create database ${name}`);
    const url = new URL(adminUrl!);
    url.pathname = `/${name}`;
    database = createDatabase(url.toString());
    await runMigrations(database.pool);
  });

  afterAll(async () => {
    await database?.close();
    await admin?.query(`drop database if exists ${name} with (force)`);
    await admin?.end();
  });

  return new Proxy({} as Database, { get: (_target, key) => database[key as keyof Database] });
}
