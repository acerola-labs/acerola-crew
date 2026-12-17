// Character names, kept per session/subagent so each one keeps its name across server restarts, and the character
// picked for each project (room) in the editor (see Office.setCharacter), with the session that owns it so a restart
// does not hand it to another open session. Everything lives in memory; `NamesStorage` (Postgres) keeps it between runs.
import { parseAppearanceParts, parseCharacterName, parseSeed, type AppearanceParts } from '../../shared/appearance/appearance.module';
import { pickName, type PersonName } from '../../shared/names.module';
import { errMsg, log } from '../log.module';
import { normalizeCwd } from './rooms.module';

/** A name stored for one session or subagent, with its look and when it was last used. */
export interface StoredName {
  name: string;
  look: 'f' | 'm';
  /** Look of the session (seed and editor parts): the same conversation reopened in another process comes back equal. */
  seed?: number;
  parts?: AppearanceParts;
  at: number;
}

/** Stored look of a session. */
export interface SessionLook {
  seed: number;
  parts?: AppearanceParts;
}

/**
 * Character picked for a room (key: normalized cwd). `owner` = sessionId of the session using it; `at` = last use,
 * for expiry.
 */
export interface StoredCharacter {
  name: string;
  look: 'f' | 'm';
  seed: number;
  parts?: AppearanceParts;
  owner?: string;
  at: number;
}

/** Everything the store keeps, as read from storage. */
export interface NamesSnapshot {
  names: Map<string, StoredName>;
  rooms: Map<string, StoredCharacter>;
}

/** What changed since the last save: a null value deletes the key. */
export interface NamesChange {
  names: Map<string, StoredName | null>;
  rooms: Map<string, StoredCharacter | null>;
}

/** Persistence backend of the names: loads the snapshot and saves the changes. */
export interface NamesStorage {
  /** Reads everything the store kept. */
  load(): Promise<NamesSnapshot>;
  /** Writes what changed since the last save. */
  save(change: NamesChange): Promise<void>;
}

/** Storage that lives only in this process: tests, and the fallback when there is no database. */
export class MemoryNamesStorage implements NamesStorage {
  readonly data: NamesSnapshot = { names: new Map(), rooms: new Map() };

  async load(): Promise<NamesSnapshot> {
    return { names: new Map(this.data.names), rooms: new Map(this.data.rooms) };
  }

  async save(change: NamesChange): Promise<void> {
    for (const [key, value] of change.names) value ? this.data.names.set(key, structuredClone(value)) : this.data.names.delete(key);
    for (const [key, value] of change.rooms) value ? this.data.rooms.set(key, structuredClone(value)) : this.data.rooms.delete(key);
  }
}

const MAX_OWNER_LENGTH = 200;

interface NamesFile {
  version: 1;
  names: Record<string, StoredName>;
  rooms?: Record<string, StoredCharacter>;
}

/** `rooms` entry read from the file, or null if something is off. */
function parseStoredCharacter(raw: unknown): StoredCharacter | null {
  if (!raw || typeof raw !== 'object') return null;
  const entry = raw as Record<string, unknown>;
  const name = parseCharacterName(entry.name);
  const seed = parseSeed(entry.seed);
  const parts = entry.parts === undefined ? {} : parseAppearanceParts(entry.parts);
  if (!name || seed === null || (entry.look !== 'f' && entry.look !== 'm') || !parts) return null;
  const character: StoredCharacter = { name, look: entry.look, seed, at: typeof entry.at === 'number' ? entry.at : 0 };
  if (Object.keys(parts).length) character.parts = parts;
  // An owner that is off does not invalidate the entry: it is up for grabs again.
  if (typeof entry.owner === 'string' && entry.owner && entry.owner.length <= MAX_OWNER_LENGTH) character.owner = entry.owner;
  return character;
}

/** Reads the legacy names.json (before the database). Entries that are off are dropped; throws if the JSON is unreadable. */
export function parseNamesFile(text: string): NamesSnapshot {
  const j = JSON.parse(text) as Partial<NamesFile>;
  const out: NamesSnapshot = { names: new Map(), rooms: new Map() };
  for (const [key, value] of Object.entries(j.names ?? {})) {
    if (value && typeof value.name === 'string' && (value.look === 'f' || value.look === 'm')) {
      const stored: StoredName = { name: value.name, look: value.look, at: typeof value.at === 'number' ? value.at : 0 };
      const seed = parseSeed(value.seed);
      if (seed !== null) {
        stored.seed = seed;
        const parts = value.parts === undefined ? undefined : parseAppearanceParts(value.parts);
        if (parts && Object.keys(parts).length) stored.parts = parts;
      }
      out.names.set(key, stored);
    }
  }
  const rooms = j.rooms && typeof j.rooms === 'object' && !Array.isArray(j.rooms) ? j.rooms : {};
  for (const [key, value] of Object.entries(rooms)) {
    const character = parseStoredCharacter(value);
    if (!character) continue;
    // A room saved before the id was normalized (lowercase drive, \\?\, file://) moves to today's id; if both spellings
    // exist, the last used wins. An id that is already normalized does not change.
    const roomId = normalizeCwd(key);
    const prev = out.rooms.get(roomId);
    if (!prev || character.at > prev.at) out.rooms.set(roomId, character);
  }
  return out;
}

function copyCharacter(character: StoredCharacter): StoredCharacter {
  return character.parts ? { ...character, parts: { ...character.parts } } : { ...character };
}

const MAX_ENTRIES = 4000;
const MAX_AGE_MS = 60 * 24 * 3_600_000;

/** In-memory store of names and room characters, saved to its storage in batches (see flush). */
export class NameStore {
  private names = new Map<string, StoredName>();
  private rooms = new Map<string, StoredCharacter>();
  private dirty: NamesChange = { names: new Map(), rooms: new Map() };
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly now: () => number;

  /** `storage` null = memory only. */
  constructor(
    private readonly storage: NamesStorage | null,
    opts: { now?: () => number } = {},
  ) {
    this.now = opts.now ?? Date.now;
  }

  async load(): Promise<void> {
    if (!this.storage) return;
    try {
      const snap = await this.storage.load();
      this.names = snap.names;
      this.rooms = snap.rooms;
    } catch (err) {
      log.warn(`could not read the saved names (${errMsg(err)}); starting empty.`);
    }
  }

  /** Name of `key`: the stored one, if it does not clash with `used`; otherwise a new one from the pool. */
  assign(key: string, used: ReadonlySet<string>): PersonName {
    const stored = this.names.get(key);
    if (stored && !used.has(stored.name)) {
      stored.at = this.now();
      this.touchName(key, stored);
      return { name: stored.name, look: stored.look };
    }
    const person = pickName(key, used);
    // Name changed because of a clash: the stored look stays (it is what recognizes the agent).
    this.remember(key, person, stored?.seed !== undefined ? { seed: stored.seed, parts: stored.parts } : undefined);
    return person;
  }

  /** Ties `person` (and the look, if given) to one more key (e.g. the new session after a /clear). */
  remember(key: string, person: PersonName, look?: SessionLook): void {
    const stored: StoredName = { name: person.name, look: person.look, at: this.now() };
    if (look) {
      stored.seed = look.seed;
      if (look.parts && Object.keys(look.parts).length) stored.parts = { ...look.parts };
    }
    this.names.set(key, stored);
    this.touchName(key, stored);
  }

  get(key: string): PersonName | undefined {
    const stored = this.names.get(key);
    return stored ? { name: stored.name, look: stored.look } : undefined;
  }

  /** Stored look of session `key` (undefined = never stored: names from earlier versions). */
  appearance(key: string): SessionLook | undefined {
    const stored = this.names.get(key);
    if (!stored || stored.seed === undefined) return undefined;
    return stored.parts ? { seed: stored.seed, parts: { ...stored.parts } } : { seed: stored.seed };
  }

  /** Stores the look of session `key` (which already has a name). */
  setAppearance(key: string, look: SessionLook): void {
    const stored = this.names.get(key);
    if (!stored) return;
    stored.seed = look.seed;
    if (look.parts && Object.keys(look.parts).length) stored.parts = { ...look.parts };
    else delete stored.parts;
    stored.at = this.now();
    this.touchName(key, stored);
  }

  /** Forgets the name and look of session `key` ("back to the draw"). */
  forget(key: string): void {
    if (!this.names.delete(key)) return;
    this.dirty.names.set(key, null);
    this.scheduleFlush();
  }

  // ---------------------------------------------------------------- character of each room (project)

  /** Character picked for a room, or undefined when none was picked. */
  character(roomId: string): StoredCharacter | undefined {
    const room = this.rooms.get(roomId);
    return room ? copyCharacter(room) : undefined;
  }

  /** Session `sessionId` starts using the room's character: it becomes the owner and the expiry is renewed. */
  claimCharacter(roomId: string, sessionId: string): void {
    const room = this.rooms.get(roomId);
    if (!room) return;
    room.at = this.now();
    room.owner = sessionId;
    this.touchRoom(roomId, room);
  }

  /** Stores the character picked for a room. */
  setCharacter(roomId: string, character: Omit<StoredCharacter, 'at'>): void {
    const stored = copyCharacter({ ...character, at: this.now() });
    this.rooms.set(roomId, stored);
    this.touchRoom(roomId, stored);
  }

  /** Forgets the character of a room. */
  clearCharacter(roomId: string): void {
    if (!this.rooms.delete(roomId)) return;
    this.dirty.rooms.set(roomId, null);
    this.scheduleFlush();
  }

  /** Names picked for the rooms (name -> room), without `exceptRoom` and without those of session `exceptOwner`. */
  reservedNames(exceptRoom?: string, exceptOwner?: string): Map<string, string> {
    const out = new Map<string, string>();
    for (const [roomId, room] of this.rooms) {
      if (roomId === exceptRoom || (exceptOwner !== undefined && room.owner === exceptOwner)) continue;
      out.set(room.name, roomId);
    }
    return out;
  }

  private touchName(key: string, stored: StoredName): void {
    this.dirty.names.set(key, stored);
    this.scheduleFlush();
  }

  private touchRoom(roomId: string, room: StoredCharacter): void {
    this.dirty.rooms.set(roomId, room);
    this.scheduleFlush();
  }

  private scheduleFlush(): void {
    if (!this.storage || this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, 2_000);
    this.timer.unref?.();
  }

  /** Drops what expired or exceeds the limit (marking it for deletion in storage). */
  private prune(): void {
    const now = this.now();
    const fresh = <T extends { at: number }>(map: Map<string, T>, dirty: Map<string, T | null>): Map<string, T> => {
      const kept = [...map]
        .filter(([, item]) => now - item.at < MAX_AGE_MS)
        .sort((left, right) => right[1].at - left[1].at)
        .slice(0, MAX_ENTRIES);
      const keptKeys = new Set(kept.map(([k]) => k));
      for (const k of map.keys()) if (!keptKeys.has(k)) dirty.set(k, null);
      return new Map(kept);
    };
    this.names = fresh(this.names, this.dirty.names);
    this.rooms = fresh(this.rooms, this.dirty.rooms);
  }

  /** Writes what changed. Safe to call any time; on failure the changes are kept for the next attempt. */
  async flush(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!this.storage) return;
    this.prune();
    if (!this.dirty.names.size && !this.dirty.rooms.size) return;
    const change = this.dirty;
    this.dirty = { names: new Map(), rooms: new Map() };
    try {
      await this.storage.save(change);
      log.clearOnce('names-write');
    } catch (err) {
      // Changes made while saving are newer: they win over the ones that failed.
      for (const [key, value] of change.names) if (!this.dirty.names.has(key)) this.dirty.names.set(key, value);
      for (const [key, value] of change.rooms) if (!this.dirty.rooms.has(key)) this.dirty.rooms.set(key, value);
      log.warnOnce('names-write', `could not save the names to the database (${errMsg(err)}); will retry.`);
      this.scheduleFlush();
    }
  }
}
