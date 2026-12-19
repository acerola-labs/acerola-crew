// Boot of the stores kept in Postgres: what the app kept in JSON files before the database existed is imported once, then the
// stores read from the database.
import { AccountNames } from '../accounts/names.module';
import type { ServerConfig } from '../config.util';
import type { Db } from '../db/client.util';
import { importLegacyFiles } from '../db/import-legacy.util';
import { PgAccountNameStorage, PgEngineStorage } from '../db/repositories/engines.module';
import { PgNamesStorage, PgRoomAliasStorage } from '../db/repositories/names.module';
import { PgStyleStorage } from '../db/repositories/styles.module';
import { EngineStore } from '../model/engines.module';
import { NameStore } from '../model/names.module';
import { RoomAliases } from '../model/room-aliases.module';
import { StyleStore } from '../model/styles.module';

/** The stores the user's choices live in. */
export interface Stores {
  names: NameStore;
  roomAliases: RoomAliases;
  accountNames: AccountNames;
  engines: EngineStore;
  styles: StyleStore;
}

/** Imports the legacy files (once) and loads each store from the database, in order. */
export async function loadStores(config: ServerConfig, database: Db): Promise<Stores> {
  await importLegacyFiles(database, [config.dataDir, ...config.legacyDirs]);
  const names = new NameStore(new PgNamesStorage(database));
  await names.load();
  // Room names chosen by the user (right click > Rename).
  const roomAliases = new RoomAliases(new PgRoomAliasStorage(database));
  await roomAliases.load();
  // Names the user chose for the accounts and the engines.
  const accountNames = new AccountNames(new PgAccountNameStorage(database));
  await accountNames.load();
  const engines = new EngineStore(new PgEngineStorage(database));
  await engines.load();
  const styles = new StyleStore(new PgStyleStorage(database));
  await styles.load();
  return { names, roomAliases, accountNames, engines, styles };
}
