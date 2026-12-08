// Entry point of the database layer: connect (waiting for Postgres to come up), migrate, hand the handle back.
import { errMsg, log } from '../log.module';
import { createDatabase, type Database } from './client.util';
import { runMigrations } from './migrate.util';

export type { Database, Db } from './client.util';

const WAIT_MS = 30_000;
const RETRY_MS = 1_000;

/** With Docker Compose the app and Postgres start together, so the first connections may be refused. */
export async function connectDatabase(url: string, waitMs = WAIT_MS): Promise<Database> {
  const database = createDatabase(url);
  const deadline = Date.now() + waitMs;
  for (let announced = false; ; ) {
    try {
      await database.pool.query('select 1');
      break;
    } catch (err) {
      if (Date.now() >= deadline) {
        await database.close();
        throw new Error(`cannot reach the database: ${errMsg(err)}`);
      }
      if (!announced) log.info(`waiting for the database (${errMsg(err)})`);
      announced = true;
      await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
    }
  }
  try {
    await runMigrations(database.pool);
  } catch (err) {
    await database.close();
    throw new Error(`database migration failed: ${errMsg(err)}`);
  }
  return database;
}
