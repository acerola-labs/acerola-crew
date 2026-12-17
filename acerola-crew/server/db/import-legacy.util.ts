// One-time import of what the app kept in JSON files before the database existed (names.json, rooms.json, the stats/ folder and the timeline/ folder). It runs at
// every boot but only does something while a file is still there: after a successful import the file is renamed to
// <name>.imported, which keeps it as a backup and makes the next boot skip it. A file that cannot be read stays where it
// is and is reported, so nothing is lost.
import { existsSync, readdirSync, readFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { parseDayFile } from '../../shared/daystats.module';
import { isDayKey, parseTimeline } from '../../shared/timeline/timeline.module';
import { parseNamesFile } from '../model/names.module';
import { parseAliasesFile } from '../model/room-aliases.module';
import { errMsg, log } from '../log.module';
import type { Db } from './client.util';
import { PgDayStatsStorage } from './repositories/daystats.module';
import { PgTimelineStorage } from './repositories/timeline.module';
import { PgNamesStorage, PgRoomAliasStorage } from './repositories/names.module';

/** Counts of what one import run brought over from the old JSON files. */
export interface ImportResult {
  names: number;
  characters: number;
  aliases: number;
  /** Days of statistics imported from stats/YYYY-MM-DD.json. */
  statsDays: number;
  /** Days of timeline imported from timeline/YYYY-MM-DD.jsonl. */
  timelineDays: number;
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

/**
 * Imports what the folders hold from earlier versions. Pass every place those files may be: the data folder and, outside
 * Docker, ~/.crew (where the app kept them before the data folder moved). A folder that does not exist is skipped.
 */
export async function importLegacyFiles(database: Db, dirs: string | readonly string[]): Promise<ImportResult> {
  const total: ImportResult = { names: 0, characters: 0, aliases: 0, statsDays: 0, timelineDays: 0 };
  for (const dir of new Set(typeof dirs === 'string' ? [dirs] : dirs)) {
    const partial = await importFrom(database, dir);
    for (const key of Object.keys(total) as Array<keyof ImportResult>) total[key] += partial[key];
  }
  if (total.names || total.characters || total.aliases || total.statsDays || total.timelineDays) {
    log.info(
      `imported ${total.names} names, ${total.characters} room characters, ${total.aliases} room names, ${total.statsDays} days of statistics and ${total.timelineDays} days of timeline from the old JSON files.`,
    );
  }
  return total;
}

/** names.json: the names and the characters of the rooms. */
async function importNames(database: Db, file: string): Promise<{ names: number; characters: number }> {
  const counts = { names: 0, characters: 0 };
  await importFile(file, async (text) => {
    const snap = parseNamesFile(text);
    await new PgNamesStorage(database).save({ names: snap.names, rooms: snap.rooms });
    counts.names = snap.names.size;
    counts.characters = snap.rooms.size;
  });
  return counts;
}

/** rooms.json: the names the user gave to rooms. */
async function importAliases(database: Db, file: string): Promise<number> {
  let count = 0;
  await importFile(file, async (text) => {
    const aliases = parseAliasesFile(text);
    const storage = new PgRoomAliasStorage(database);
    // The file only kept the comparable key, so that is what becomes the room path until the room is seen again.
    for (const [key, name] of aliases) await storage.save(key, name);
    count = aliases.size;
  });
  return count;
}

/** The names of the files of a folder that pass the filter, sorted; a folder that does not exist has none. */
function listFiles(dir: string, accept: (fileName: string) => boolean): string[] {
  try {
    return readdirSync(dir).filter(accept).sort();
  } catch {
    return [];
  }
}

// One file per day. A day already in the database (a previous partial import) is replaced by the file's.
async function importStats(database: Db, statsDir: string): Promise<number> {
  const stats = new PgDayStatsStorage(database);
  let imported = 0;
  for (const name of listFiles(statsDir, (fileName) => /^\d{4}-\d{2}-\d{2}\.json$/.test(fileName))) {
    const key = name.slice(0, 10);
    const done = await importFile(join(statsDir, name), async (text) => {
      const day = parseDayFile(JSON.parse(text), key);
      if (!day) throw new Error('not a stats day file');
      await stats.saveDay(day.toFile());
    });
    if (done) imported++;
  }
  return imported;
}

// The timeline: one JSONL file per day. A day already in the database is skipped (the file stays), so records are never
// doubled; the player only needs the day's records in order, which the file already has.
async function importTimeline(database: Db, timelineDir: string): Promise<number> {
  const timeline = new PgTimelineStorage(database);
  const files = listFiles(timelineDir, (fileName) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(fileName) && isDayKey(fileName.slice(0, 10)));
  let imported = 0;
  for (const name of files) {
    const day = name.slice(0, 10);
    const done = await importFile(join(timelineDir, name), async (text) => {
      if ((await timeline.dayBytes(day)) > 0) throw new Error(`the database already has a timeline for ${day}`);
      const records = parseTimeline(text);
      if (!records.length) throw new Error('no readable record');
      await timeline.append(
        records.map((record) => ({ day, at: record.at, record, bytes: Buffer.byteLength(JSON.stringify(record)) + 1 })),
      );
    });
    if (done) imported++;
  }
  return imported;
}

async function importFrom(database: Db, dataDir: string): Promise<ImportResult> {
  const { names, characters } = await importNames(database, join(dataDir, 'names.json'));
  const aliases = await importAliases(database, join(dataDir, 'rooms.json'));
  const statsDays = await importStats(database, join(dataDir, 'stats'));
  const timelineDays = await importTimeline(database, join(dataDir, 'timeline'));
  return { names, characters, aliases, statsDays, timelineDays };
}
