// Postgres implementation of the name store (agent names and the character of each room) and of the room names.
// The rest of the app never talks to Drizzle: it uses NameStore / RoomAliases, which call these through their storage
// interfaces.
import { eq, inArray, isNull, sql } from 'drizzle-orm';
import type { NamesChange, NamesSnapshot, NamesStorage, StoredCharacter, StoredName } from '../../model/names.module';
import { pathKey, type RoomAliasStorage } from '../../model/room-aliases.module';
import type { Db } from '../client.util';
import { agentNames, characters, rooms } from '../schema/all-tables.module';
import { PARTS_VERSION, readParts } from './parts.module';

const asLook = (value: string): 'f' | 'm' => (value === 'm' ? 'm' : 'f');
const hasParts = (parts: object): boolean => Object.keys(parts).length > 0;

/** A Drizzle transaction on the application database. */
type Transaction = Parameters<Parameters<Db['transaction']>[0]>[0];

/** Inserts the agent names, updating the ones whose session key already exists. */
async function upsertAgentNames(transaction: Transaction, names: Array<[string, StoredName]>): Promise<void> {
  await transaction
    .insert(agentNames)
    .values(
      names.map(([sessionKey, value]) => ({
        sessionKey,
        name: value.name,
        look: value.look,
        seed: value.seed ?? null,
        parts: value.parts ?? {},
        partsVersion: PARTS_VERSION,
        lastUsedAt: new Date(value.at),
      })),
    )
    .onConflictDoUpdate({
      target: agentNames.sessionKey,
      set: {
        name: sql`excluded.name`,
        look: sql`excluded.look`,
        seed: sql`excluded.seed`,
        parts: sql`excluded.parts`,
        partsVersion: sql`excluded.parts_version`,
        lastUsedAt: sql`excluded.last_used_at`,
      },
    });
}

/** Removes the character of a room (the room row stays). */
async function deleteRoomCharacter(transaction: Transaction, roomId: string): Promise<void> {
  await transaction.delete(characters).where(
    inArray(
      characters.roomId,
      transaction
        .select({ id: rooms.id })
        .from(rooms)
        .where(eq(rooms.pathKey, pathKey(roomId))),
    ),
  );
}

/** Creates the room row if needed and inserts or updates the character of the room. */
async function upsertRoomCharacter(transaction: Transaction, roomId: string, value: StoredCharacter): Promise<void> {
  const [room] = await transaction
    .insert(rooms)
    .values({ pathKey: pathKey(roomId), path: roomId })
    .onConflictDoUpdate({ target: rooms.pathKey, set: { path: roomId, updatedAt: sql`now()` } })
    .returning({ id: rooms.id });
  const row = {
    name: value.name,
    look: value.look,
    seed: value.seed,
    parts: value.parts ?? {},
    partsVersion: PARTS_VERSION,
    ownerSession: value.owner ?? null,
    lastUsedAt: new Date(value.at),
  };
  await transaction
    .insert(characters)
    .values({ roomId: room.id, ...row })
    .onConflictDoUpdate({ target: characters.roomId, set: row });
}

/** Postgres storage for the agent names and the characters of the rooms. */
export class PgNamesStorage implements NamesStorage {
  private readonly db: Db;

  constructor(database: Db) {
    this.db = database;
  }

  async load(): Promise<NamesSnapshot> {
    const out: NamesSnapshot = { names: new Map(), rooms: new Map() };
    for (const row of await this.db.select().from(agentNames)) {
      const stored: StoredName = { name: row.name, look: asLook(row.look), at: row.lastUsedAt.getTime() };
      if (row.seed !== null) {
        stored.seed = row.seed;
        const parts = readParts(row.parts, row.partsVersion);
        if (hasParts(parts)) stored.parts = parts;
      }
      out.names.set(row.sessionKey, stored);
    }
    const chars = await this.db
      .select({ c: characters, path: rooms.path })
      .from(characters)
      .innerJoin(rooms, eq(rooms.id, characters.roomId));
    for (const { c: character, path } of chars) {
      const stored: StoredCharacter = {
        name: character.name,
        look: asLook(character.look),
        seed: character.seed,
        at: character.lastUsedAt.getTime(),
      };
      const parts = readParts(character.parts, character.partsVersion);
      if (hasParts(parts)) stored.parts = parts;
      if (character.ownerSession) stored.owner = character.ownerSession;
      out.rooms.set(path, stored);
    }
    return out;
  }

  async save(change: NamesChange): Promise<void> {
    await this.db.transaction(async (transaction) => {
      const gone = [...change.names].filter(([, value]) => value === null).map(([key]) => key);
      if (gone.length) await transaction.delete(agentNames).where(inArray(agentNames.sessionKey, gone));
      const names = [...change.names].filter((entry): entry is [string, StoredName] => entry[1] !== null);
      if (names.length) await upsertAgentNames(transaction, names);
      for (const [roomId, value] of change.rooms) {
        if (value === null) await deleteRoomCharacter(transaction, roomId);
        else await upsertRoomCharacter(transaction, roomId, value);
      }
    });
  }
}

/** Postgres storage for the room names (and the room rows they belong to). */
export class PgRoomAliasStorage implements RoomAliasStorage {
  private readonly db: Db;

  constructor(database: Db) {
    this.db = database;
  }

  async load(): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    for (const row of await this.db.select({ key: rooms.pathKey, name: rooms.name }).from(rooms)) if (row.name) out.set(row.key, row.name);
    return out;
  }

  async save(path: string, name: string | null): Promise<void> {
    const key = pathKey(path);
    if (name) {
      // The path is only set when the room is created: the character editor keeps it in the office's own spelling.
      await this.db
        .insert(rooms)
        .values({ pathKey: key, path, name })
        .onConflictDoUpdate({ target: rooms.pathKey, set: { name, updatedAt: sql`now()` } });
      return;
    }
    await this.db
      .update(rooms)
      .set({ name: null, updatedAt: sql`now()` })
      .where(eq(rooms.pathKey, key));
    // A room with neither a name nor a character says nothing: drop it.
    await this.db
      .delete(rooms)
      .where(
        sql`${rooms.pathKey} = ${key} and ${isNull(rooms.name)} and not exists (select 1 from ${characters} where ${characters.roomId} = ${rooms.id})`,
      );
  }
}
