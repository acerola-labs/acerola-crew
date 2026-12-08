// Postgres connection: one pool for the whole server and the Drizzle handle on top of it.
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { errMsg, log } from '../log.module';
import * as schema from './schema/all-tables.module';

export type Db = NodePgDatabase<typeof schema>;

export interface Database {
  readonly pool: pg.Pool;
  readonly db: Db;
  /** Closes every connection; call it once when the server shuts down. */
  close(): Promise<void>;
}

export function createDatabase(url: string): Database {
  const pool = new pg.Pool({ connectionString: url, max: 10, application_name: 'crew' });
  // A broken idle connection emits 'error' on the pool; without a listener Node would crash the process.
  pool.on('error', (err) => log.warn(`database pool error: ${errMsg(err)}`));
  return { pool, db: drizzle(pool, { schema }), close: () => pool.end() };
}
