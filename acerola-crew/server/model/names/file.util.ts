// Reads the legacy names.json (the file the names lived in before the database) into a NamesSnapshot.
import { parseAppearanceParts, parseCharacterName, parseSeed } from '../../../shared/appearance/appearance.module';
import { normalizeCwd } from '../rooms.module';
import type { NamesSnapshot, StoredCharacter, StoredName } from '../names.module';

const MAX_OWNER_LENGTH = 200;

interface NamesFile {
  version: 1;
  names: Record<string, StoredName>;
  rooms?: Record<string, StoredCharacter>;
}

/** The editor parts of a stored look, or undefined when there are none worth keeping. */
function nonEmptyParts(raw: unknown): StoredName['parts'] {
  const parts = raw === undefined ? undefined : parseAppearanceParts(raw);
  return parts && Object.keys(parts).length ? parts : undefined;
}

/** The look of a stored entry: 'f' or 'm', or undefined when it is anything else. */
function lookOf(value: unknown): 'f' | 'm' | undefined {
  return value === 'f' || value === 'm' ? value : undefined;
}

/** The owner of a stored room; one that is off does not invalidate the entry: the room is up for grabs again. */
function ownerOf(value: unknown): string | undefined {
  return typeof value === 'string' && value && value.length <= MAX_OWNER_LENGTH ? value : undefined;
}

/** The editor parts of a stored room: none stored is an empty set; null when what is stored is off. */
function storedParts(raw: unknown): ReturnType<typeof parseAppearanceParts> {
  return raw === undefined ? {} : parseAppearanceParts(raw);
}

/** A stored time of last use: the number, or 0 when it is missing. */
function timeOf(value: unknown): number {
  return typeof value === 'number' ? value : 0;
}

/** `rooms` entry read from the file, or null if something is off. */
function parseStoredCharacter(raw: unknown): StoredCharacter | null {
  if (!raw || typeof raw !== 'object') return null;
  const entry = raw as Record<string, unknown>;
  const name = parseCharacterName(entry.name);
  const seed = parseSeed(entry.seed);
  const look = lookOf(entry.look);
  const parts = storedParts(entry.parts);
  if (!name || seed === null || !look || !parts) return null;
  const character: StoredCharacter = { name, look, seed, at: timeOf(entry.at) };
  if (Object.keys(parts).length) character.parts = parts;
  const owner = ownerOf(entry.owner);
  if (owner) character.owner = owner;
  return character;
}

/** `names` entry read from the file, or null if something is off. */
function parseStoredName(value: Partial<StoredName> | null | undefined): StoredName | null {
  if (!value || typeof value.name !== 'string' || (value.look !== 'f' && value.look !== 'm')) return null;
  const stored: StoredName = { name: value.name, look: value.look, at: typeof value.at === 'number' ? value.at : 0 };
  const seed = parseSeed(value.seed);
  if (seed === null) return stored;
  stored.seed = seed;
  const parts = nonEmptyParts(value.parts);
  if (parts) stored.parts = parts;
  return stored;
}

/** Adds a parsed room to the snapshot under today's id; if both spellings exist, the last used wins. */
function addRoom(rooms: Map<string, StoredCharacter>, key: string, character: StoredCharacter): void {
  // A room saved before the id was normalized (lowercase drive, \\?\, file://) moves to today's id; if both spellings
  // exist, the last used wins. An id that is already normalized does not change.
  const roomId = normalizeCwd(key);
  const prev = rooms.get(roomId);
  if (!prev || character.at > prev.at) rooms.set(roomId, character);
}

/** Reads the legacy names.json (before the database). Entries that are off are dropped; throws if the JSON is unreadable. */
export function parseNamesFile(text: string): NamesSnapshot {
  const j = JSON.parse(text) as Partial<NamesFile>;
  const out: NamesSnapshot = { names: new Map(), rooms: new Map() };
  for (const [key, value] of Object.entries(j.names ?? {})) {
    const stored = parseStoredName(value);
    if (stored) out.names.set(key, stored);
  }
  const rooms = j.rooms && typeof j.rooms === 'object' && !Array.isArray(j.rooms) ? j.rooms : {};
  for (const [key, value] of Object.entries(rooms)) {
    const character = parseStoredCharacter(value);
    if (character) addRoom(out.rooms, key, character);
  }
  return out;
}
