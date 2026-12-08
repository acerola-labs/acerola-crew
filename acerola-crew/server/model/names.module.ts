// Character names, kept per session/subagent so each one keeps its name across server restarts, and the character
// picked for each project (room) in the editor (see Office.setCharacter), with the session that owns it so a restart
// does not hand it to another open session. Everything lives in memory; `NamesStorage` (Postgres) keeps it between runs.
import { parseAppearanceParts, parseCharacterName, parseSeed, type AppearanceParts } from '../../shared/appearance.module';
import { pickName, type PersonName } from '../../shared/names.module';
import { errMsg, log } from '../log.module';
import { normalizeCwd } from './rooms.module';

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

export interface NamesStorage {
  load(): Promise<NamesSnapshot>;
  save(change: NamesChange): Promise<void>;
}

/** Storage that lives only in this process: tests, and the fallback when there is no database. */
export class MemoryNamesStorage implements NamesStorage {
  readonly data: NamesSnapshot = { names: new Map(), rooms: new Map() };

  async load(): Promise<NamesSnapshot> {
    return { names: new Map(this.data.names), rooms: new Map(this.data.rooms) };
  }

  async save(change: NamesChange): Promise<void> {
    for (const [key, v] of change.names) v ? this.data.names.set(key, structuredClone(v)) : this.data.names.delete(key);
    for (const [key, v] of change.rooms) v ? this.data.rooms.set(key, structuredClone(v)) : this.data.rooms.delete(key);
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
  const v = raw as Record<string, unknown>;
  const name = parseCharacterName(v.name);
  const seed = parseSeed(v.seed);
  const parts = v.parts === undefined ? {} : parseAppearanceParts(v.parts);
  if (!name || seed === null || (v.look !== 'f' && v.look !== 'm') || !parts) return null;
  const c: StoredCharacter = { name, look: v.look, seed, at: typeof v.at === 'number' ? v.at : 0 };
  if (Object.keys(parts).length) c.parts = parts;
  // An owner that is off does not invalidate the entry: it is up for grabs again.
  if (typeof v.owner === 'string' && v.owner && v.owner.length <= MAX_OWNER_LENGTH) c.owner = v.owner;
  return c;
}

/** Reads the legacy names.json (before the database). Entries that are off are dropped; throws if the JSON is unreadable. */
export function parseNamesFile(text: string): NamesSnapshot {
  const j = JSON.parse(text) as Partial<NamesFile>;
  const out: NamesSnapshot = { names: new Map(), rooms: new Map() };
  for (const [key, v] of Object.entries(j.names ?? {})) {
    if (v && typeof v.name === 'string' && (v.look === 'f' || v.look === 'm')) {
      const s: StoredName = { name: v.name, look: v.look, at: typeof v.at === 'number' ? v.at : 0 };
      const seed = parseSeed(v.seed);
      if (seed !== null) {
        s.seed = seed;
        const parts = v.parts === undefined ? undefined : parseAppearanceParts(v.parts);
        if (parts && Object.keys(parts).length) s.parts = parts;
      }
      out.names.set(key, s);
    }
  }
  const rooms = j.rooms && typeof j.rooms === 'object' && !Array.isArray(j.rooms) ? j.rooms : {};
  for (const [key, v] of Object.entries(rooms)) {
    const c = parseStoredCharacter(v);
    if (!c) continue;
    // A room saved before the id was normalized (lowercase drive, \\?\, file://) moves to today's id; if both spellings
    // exist, the last used wins. An id that is already normalized does not change.
    const roomId = normalizeCwd(key);
    const prev = out.rooms.get(roomId);
    if (!prev || c.at > prev.at) out.rooms.set(roomId, c);
  }
  return out;
}

function copyCharacter(c: StoredCharacter): StoredCharacter {
  return c.parts ? { ...c, parts: { ...c.parts } } : { ...c };
}

const MAX_ENTRIES = 4000;
const MAX_AGE_MS = 60 * 24 * 3_600_000;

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
    const s: StoredName = { name: person.name, look: person.look, at: this.now() };
    if (look) {
      s.seed = look.seed;
      if (look.parts && Object.keys(look.parts).length) s.parts = { ...look.parts };
    }
    this.names.set(key, s);
    this.touchName(key, s);
  }

  get(key: string): PersonName | undefined {
    const s = this.names.get(key);
    return s ? { name: s.name, look: s.look } : undefined;
  }

  /** Stored look of session `key` (undefined = never stored: names from earlier versions). */
  appearance(key: string): SessionLook | undefined {
    const s = this.names.get(key);
    if (!s || s.seed === undefined) return undefined;
    return s.parts ? { seed: s.seed, parts: { ...s.parts } } : { seed: s.seed };
  }

  /** Stores the look of session `key` (which already has a name). */
  setAppearance(key: string, look: SessionLook): void {
    const s = this.names.get(key);
    if (!s) return;
    s.seed = look.seed;
    if (look.parts && Object.keys(look.parts).length) s.parts = { ...look.parts };
    else delete s.parts;
    s.at = this.now();
    this.touchName(key, s);
  }

  /** Forgets the name and look of session `key` ("back to the draw"). */
  forget(key: string): void {
    if (!this.names.delete(key)) return;
    this.dirty.names.set(key, null);
    this.scheduleFlush();
  }

  // ---------------------------------------------------------------- character of each room (project)

  character(roomId: string): StoredCharacter | undefined {
    const c = this.rooms.get(roomId);
    return c ? copyCharacter(c) : undefined;
  }

  /** Session `sessionId` starts using the room's character: it becomes the owner and the expiry is renewed. */
  claimCharacter(roomId: string, sessionId: string): void {
    const c = this.rooms.get(roomId);
    if (!c) return;
    c.at = this.now();
    c.owner = sessionId;
    this.touchRoom(roomId, c);
  }

  setCharacter(roomId: string, c: Omit<StoredCharacter, 'at'>): void {
    const stored = copyCharacter({ ...c, at: this.now() });
    this.rooms.set(roomId, stored);
    this.touchRoom(roomId, stored);
  }

  clearCharacter(roomId: string): void {
    if (!this.rooms.delete(roomId)) return;
    this.dirty.rooms.set(roomId, null);
    this.scheduleFlush();
  }

  /** Names picked for the rooms (name -> room), without `exceptRoom` and without those of session `exceptOwner`. */
  reservedNames(exceptRoom?: string, exceptOwner?: string): Map<string, string> {
    const out = new Map<string, string>();
    for (const [roomId, c] of this.rooms) {
      if (roomId === exceptRoom || (exceptOwner !== undefined && c.owner === exceptOwner)) continue;
      out.set(c.name, roomId);
    }
    return out;
  }

  private touchName(key: string, s: StoredName): void {
    this.dirty.names.set(key, s);
    this.scheduleFlush();
  }

  private touchRoom(roomId: string, c: StoredCharacter): void {
    this.dirty.rooms.set(roomId, c);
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
    const fresh = <T extends { at: number }>(m: Map<string, T>, dirty: Map<string, T | null>): Map<string, T> => {
      const kept = [...m]
        .filter(([, v]) => now - v.at < MAX_AGE_MS)
        .sort((a, b) => b[1].at - a[1].at)
        .slice(0, MAX_ENTRIES);
      const keptKeys = new Set(kept.map(([k]) => k));
      for (const k of m.keys()) if (!keptKeys.has(k)) dirty.set(k, null);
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
      for (const [k, v] of change.names) if (!this.dirty.names.has(k)) this.dirty.names.set(k, v);
      for (const [k, v] of change.rooms) if (!this.dirty.rooms.has(k)) this.dirty.rooms.set(k, v);
      log.warnOnce('names-write', `could not save the names to the database (${errMsg(err)}); will retry.`);
      this.scheduleFlush();
    }
  }
}
