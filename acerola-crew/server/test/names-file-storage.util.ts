// Test helper: a NamesStorage that keeps the legacy names.json format on disk. It lets the tests seed the store with the
// old file (the format the importer reads), restart a store over the same file and inspect what was written.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseNamesFile, type NamesChange, type NamesSnapshot, type NamesStorage } from '../model/names.module';

/** A NamesStorage backed by a names.json file in the legacy format (for the tests). */
export function fileStorage(file: string): NamesStorage {
  const read = (): NamesSnapshot => {
    try {
      return parseNamesFile(readFileSync(file, 'utf8'));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { names: new Map(), rooms: new Map() };
      throw err;
    }
  };
  return {
    async load() {
      return read();
    },
    async save(change: NamesChange) {
      const snap = read();
      for (const [k, value] of change.names) value ? snap.names.set(k, value) : snap.names.delete(k);
      for (const [k, value] of change.rooms) value ? snap.rooms.set(k, value) : snap.rooms.delete(k);
      mkdirSync(dirname(file), { recursive: true });
      const data: Record<string, unknown> = { version: 1, names: Object.fromEntries(snap.names) };
      if (snap.rooms.size) data.rooms = Object.fromEntries(snap.rooms);
      writeFileSync(file, JSON.stringify(data));
    },
  };
}
