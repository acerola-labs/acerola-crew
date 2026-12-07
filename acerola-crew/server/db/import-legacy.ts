// One-time import of what the app kept in JSON files before the database existed (names.json, rooms.json, the stats/ folder and the timeline/ folder). It runs at
// every boot but only does something while a file is still there: after a successful import the file is renamed to
// <name>.imported, which keeps it as a backup and makes the next boot skip it. A file that cannot be read stays where it
// is and is reported, so nothing is lost.
import { existsSync, readdirSync, readFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { parseDayFile } from '../../shared/daystats';
import { isDayKey, parseTimeline } from '../../shared/timeline';
import { parseNamesFile } from '../model/names';
import { parseAliasesFile } from '../model/room-aliases';
import { errMsg, log } from '../log';
import type { Db } from './client';
import { PgDayStatsStorage } from './repositories/daystats';
import { PgTimelineStorage } from './repositories/timeline';
import { PgNamesStorage, PgRoomAliasStorage } from './repositories/names';

export interface ImportResult {
  names: number;
  characters: number;
  aliases: number;
  /** Days of statistics imported from stats/AAAA-MM-DD.json. */
  statsDays: number;
  /** Days of timeline imported from timeline/AAAA-MM-DD.jsonl. */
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

export async function importLegacyFiles(db: Db, dataDir: string): Promise<ImportResult> {
  const result: ImportResult = { names: 0, characters: 0, aliases: 0, statsDays: 0, timelineDays: 0 };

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

  // One file per day. A day already in the database (a previous partial import) is replaced by the file's.
  const statsDir = join(dataDir, 'stats');
  let names: string[] = [];
  try {
    names = readdirSync(statsDir).filter((n) => /^\d{4}-\d{2}-\d{2}\.json$/.test(n));
  } catch {
    // no stats/ folder: nothing to import
  }
  const stats = new PgDayStatsStorage(db);
  for (const name of names.sort()) {
    const key = name.slice(0, 10);
    const imported = await importFile(join(statsDir, name), async (text) => {
      const day = parseDayFile(JSON.parse(text), key);
      if (!day) throw new Error('not a stats day file');
      await stats.saveDay(day.toFile());
    });
    if (imported) result.statsDays++;
  }

  // The timeline: one JSONL file per day. A day already in the database is skipped (the file stays), so records are never
  // doubled; the player only needs the day's records in order, which the file already has.
  const timelineDir = join(dataDir, 'timeline');
  let timelineFiles: string[] = [];
  try {
    timelineFiles = readdirSync(timelineDir).filter((n) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(n) && isDayKey(n.slice(0, 10)));
  } catch {
    // no timeline/ folder: nothing to import
  }
  const timeline = new PgTimelineStorage(db);
  for (const name of timelineFiles.sort()) {
    const day = name.slice(0, 10);
    const imported = await importFile(join(timelineDir, name), async (text) => {
      if ((await timeline.dayBytes(day)) > 0) throw new Error(`the database already has a timeline for ${day}`);
      const records = parseTimeline(text);
      if (!records.length) throw new Error('no readable record');
      await timeline.append(records.map((record) => ({ day, at: record.at, record, bytes: Buffer.byteLength(JSON.stringify(record)) + 1 })));
    });
    if (imported) result.timelineDays++;
  }

  if (result.names || result.characters || result.aliases || result.statsDays || result.timelineDays) {
    log.info(`imported ${result.names} names, ${result.characters} room characters, ${result.aliases} room names, ${result.statsDays} days of statistics and ${result.timelineDays} days of timeline from the old JSON files.`);
  }
  return result;
}
