// One-time import of what the app kept in JSON files before the database existed (names.json, rooms.json). It runs at
// every boot but only does something while a file is still there: after a successful import the file is renamed to
// <name>.imported, which keeps it as a backup and makes the next boot skip it. A file that cannot be read stays where it
// is and is reported, so nothing is lost.
import { existsSync, readFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { parseNamesFile } from '../model/names';
import { parseAliasesFile } from '../model/room-aliases';
import { errMsg, log } from '../log';
import type { Db } from './client';
import { PgNamesStorage, PgRoomAliasStorage } from './repositories/names';

export interface ImportResult {
  names: number;
  characters: number;
  aliases: number;
}

/** Runs `step` for the file if it exists; on success the file becomes `<file>.imported`. */
async function importFile(file: string, step: (text: string) => Promise<void>): Promise<boolean> {
  if (!existsSync(file)) return false;
  try {
    await step(readFileSync(file, 'utf8'));
    renameSync(file, `${file}.imported`);
    return true;
  } catch (err) {
    log.warn(`could not import ${file} (${errMsg(err)}); it stays where it is.`);
    return false;
  }
}

export async function importLegacyFiles(db: Db, dataDir: string): Promise<ImportResult> {
  const result: ImportResult = { names: 0, characters: 0, aliases: 0 };

  await importFile(join(dataDir, 'names.json'), async (text) => {
    const snap = parseNamesFile(text);
    await new PgNamesStorage(db).save({ names: snap.names, rooms: snap.rooms });
    result.names = snap.names.size;
    result.characters = snap.rooms.size;
  });

  await importFile(join(dataDir, 'rooms.json'), async (text) => {
    const aliases = parseAliasesFile(text);
    const storage = new PgRoomAliasStorage(db);
    // The file only kept the comparable key, so that is what becomes the room path until the room is seen again.
    for (const [key, name] of aliases) await storage.save(key, name);
    result.aliases = aliases.size;
  });

  if (result.names || result.characters || result.aliases) {
    log.info(`imported ${result.names} names, ${result.characters} room characters and ${result.aliases} room names from the old JSON files.`);
  }
  return result;
}
