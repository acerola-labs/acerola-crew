// Room names chosen by the user (right click > Rename), kept per folder. Without an alias the room uses the folder name
// (model/rooms.ts roomDisplayNames); `defaults` gives fixed names to known folders (the assets folder shows as "Arquiteto").
import { errMsg, log } from '../log.module';

/** Longest room name accepted, in characters. */
export const ROOM_NAME_MAX = 40;

/** Comparable key of a path (forward slashes, no trailing slash, case-insensitive). */
export function pathKey(path: string): string {
  return path.trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

/** Persistence contract for the room names: loads every alias and stores or removes one. */
export interface RoomAliasStorage {
  /** Every alias, by `pathKey`. */
  load(): Promise<Map<string, string>>;
  /** Stores the alias of `path`; null removes it. */
  save(path: string, name: string | null): Promise<void>;
}

/** Storage that lives only in this process: tests. */
export class MemoryRoomAliasStorage implements RoomAliasStorage {
  readonly data = new Map<string, string>();

  async load(): Promise<Map<string, string>> {
    return new Map(this.data);
  }

  async save(path: string, name: string | null): Promise<void> {
    if (name) this.data.set(pathKey(path), name);
    else this.data.delete(pathKey(path));
  }
}

/** Reads the legacy rooms.json (before the database). Throws if the JSON is unreadable. */
export function parseAliasesFile(text: string): Map<string, string> {
  const out = new Map<string, string>();
  const j = JSON.parse(text) as { aliases?: Record<string, unknown> };
  for (const [k, value] of Object.entries(j.aliases ?? {}))
    if (typeof value === 'string' && value.trim()) out.set(pathKey(k), value.trim().slice(0, ROOM_NAME_MAX));
  return out;
}

/** Room names per folder: user aliases first, then the fixed defaults, written through the optional storage. */
export class RoomAliases {
  private aliases = new Map<string, string>();
  private readonly defaults = new Map<string, string>();
  private queue: Promise<void> = Promise.resolve();

  /** `storage` null = memory only (tests). */
  constructor(private readonly storage: RoomAliasStorage | null) {}

  async load(): Promise<void> {
    if (!this.storage) return;
    try {
      this.aliases = await this.storage.load();
    } catch (err) {
      log.warn(`could not read the room names (${errMsg(err)}); no custom room names.`);
    }
  }

  /** Fixed name for a folder when the user has not picked another. */
  setDefault(path: string, name: string): void {
    this.defaults.set(pathKey(path), name);
  }

  get(path: string): string | undefined {
    const k = pathKey(path);
    return this.aliases.get(k) ?? this.defaults.get(k);
  }

  /** Sets the room name of the folder; empty goes back to the default. Returns the name in use. */
  set(path: string, name: string): string | undefined {
    const k = pathKey(path);
    const clean = name.replace(/\s+/g, ' ').trim().slice(0, ROOM_NAME_MAX);
    if (clean) this.aliases.set(k, clean);
    else this.aliases.delete(k);
    const storage = this.storage;
    // One write at a time, in the order the user made them.
    if (storage)
      this.queue = this.queue
        .then(() => storage.save(path, clean || null))
        .catch((err) => log.warn(`could not save the room name (${errMsg(err)}).`));
    return this.get(path);
  }

  /** Resolves when every write made so far has finished (shutdown, tests). */
  flush(): Promise<void> {
    return this.queue;
  }
}
