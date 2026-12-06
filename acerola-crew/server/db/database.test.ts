// Integration test against a real Postgres, the same major version as production. Skipped when CREW_TEST_DATABASE_URL
// is not set (see .config/docker/compose.dev.yml); CI always sets it. It also enforces the rule that every database
// object is documented: a table or column added without a COMMENT fails here.
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase, type Database } from './client';
import { runMigrations } from './migrate';

const adminUrl = process.env.CREW_TEST_DATABASE_URL;

describe.skipIf(!adminUrl)('database', () => {
  // Each run gets its own throwaway database, so tests never touch real data and can run in parallel.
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

  const rows = async (sql: string): Promise<string[]> => (await database.pool.query<{ item: string }>(sql)).rows.map((r) => r.item);

  it('runs on the Postgres major version the project targets', async () => {
    const { rows: version } = await database.pool.query<{ n: number }>('select current_setting(\'server_version_num\')::int as n');
    expect(Math.floor(version[0].n / 10000)).toBeGreaterThanOrEqual(19);
  });

  it('applies the migrations again without changing anything', async () => {
    await expect(runMigrations(database.pool)).resolves.toBeUndefined();
    expect(await rows('select schema_name as item from information_schema.schemata where schema_name in (\'app\', \'history\', \'storage\') order by 1')).toEqual(['app', 'history', 'storage']);
  });

  it('documents the database', async () => {
    const comment = await rows("select shobj_description(oid, 'pg_database') as item from pg_database where datname = current_database()");
    expect(comment[0]).toBeTruthy();
  });

  it('documents every schema', async () => {
    const missing = await rows(`
      select nspname as item from pg_namespace
      where nspname not like 'pg\\_%' and nspname not in ('information_schema', 'public')
        and obj_description(oid, 'pg_namespace') is null`);
    expect(missing, 'schemas without COMMENT ON SCHEMA').toEqual([]);
  });

  it('documents every table, view and column', async () => {
    const tables = await rows(`
      select n.nspname || '.' || c.relname as item from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where c.relkind in ('r', 'p', 'v', 'm') and n.nspname not like 'pg\\_%' and n.nspname not in ('information_schema', 'public')
        and obj_description(c.oid, 'pg_class') is null`);
    expect(tables, 'tables without COMMENT ON TABLE').toEqual([]);

    const columns = await rows(`
      select n.nspname || '.' || c.relname || '.' || a.attname as item
      from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
      where a.attnum > 0 and not a.attisdropped and c.relkind in ('r', 'p', 'v', 'm')
        and n.nspname not like 'pg\\_%' and n.nspname not in ('information_schema', 'public')
        and col_description(c.oid, a.attnum) is null`);
    expect(columns, 'columns without COMMENT ON COLUMN').toEqual([]);
  });
});
