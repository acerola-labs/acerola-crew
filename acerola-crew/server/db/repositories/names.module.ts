// Postgres implementation of the name store (agent names and the character of each room) and of the room names.
// The rest of the app never talks to Drizzle: it uses NameStore / RoomAliases, which call these through their storage
// interfaces.
import { eq, inArray, isNull, sql } from 'drizzle-orm';
import type { NamesChange, NamesSnapshot, NamesStorage, StoredCharacter, StoredName } from '../../model/names.module';
import { pathKey, type RoomAliasStorage } from '../../model/room-aliases.module';
import type { Db } from '../client.util';
import { agentNames, characters, rooms } from '../schema/all-tables.module';
import { PARTS_VERSION, readParts } from './parts.module';

const asLook = (v: string): 'f' | 'm' => (v === 'm' ? 'm' : 'f');
const hasParts = (p: object): boolean => Object.keys(p).length > 0;

export class PgNamesStorage implements NamesStorage {
  constructor(private readonly db: Db) {}

  async load(): Promise<NamesSnapshot> {
    const out: NamesSnapshot = { names: new Map(), rooms: new Map() };
    for (const r of await this.db.select().from(agentNames)) {
      const s: StoredName = { name: r.name, look: asLook(r.look), at: r.lastUsedAt.getTime() };
      if (r.seed !== null) {
        s.seed = r.seed;
        const parts = readParts(r.parts, r.partsVersion);
        if (hasParts(parts)) s.parts = parts;
      }
      out.names.set(r.sessionKey, s);
    }
    const chars = await this.db.select({ c: characters, path: rooms.path }).from(characters).innerJoin(rooms, eq(rooms.id, characters.roomId));
    for (const { c, path } of chars) {
      const v: StoredCharacter = { name: c.name, look: asLook(c.look), seed: c.seed, at: c.lastUsedAt.getTime() };
      const parts = readParts(c.parts, c.partsVersion);
      if (hasParts(parts)) v.parts = parts;
      if (c.ownerSession) v.owner = c.ownerSession;
      out.rooms.set(path, v);
    }
    return out;
  }

  async save(change: NamesChange): Promise<void> {
    await this.db.transaction(async (tx) => {
      const gone = [...change.names].filter(([, v]) => v === null).map(([k]) => k);
      if (gone.length) await tx.delete(agentNames).where(inArray(agentNames.sessionKey, gone));
      const names = [...change.names].filter((e): e is [string, StoredName] => e[1] !== null);
      if (names.length) {
        await tx
          .insert(agentNames)
          .values(
            names.map(([sessionKey, v]) => ({
              sessionKey,
              name: v.name,
              look: v.look,
              seed: v.seed ?? null,
              parts: v.parts ?? {},
              partsVersion: PARTS_VERSION,
              lastUsedAt: new Date(v.at),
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
      for (const [roomId, v] of change.rooms) {
        if (v === null) {
          await tx.delete(characters).where(inArray(characters.roomId, tx.select({ id: rooms.id }).from(rooms).where(eq(rooms.pathKey, pathKey(roomId)))));
          continue;
        }
        const [room] = await tx
          .insert(rooms)
          .values({ pathKey: pathKey(roomId), path: roomId })
          .onConflictDoUpdate({ target: rooms.pathKey, set: { path: roomId, updatedAt: sql`now()` } })
          .returning({ id: rooms.id });
        const row = {
          name: v.name,
          look: v.look,
          seed: v.seed,
          parts: v.parts ?? {},
          partsVersion: PARTS_VERSION,
          ownerSession: v.owner ?? null,
          lastUsedAt: new Date(v.at),
        };
        await tx.insert(characters).values({ roomId: room.id, ...row }).onConflictDoUpdate({ target: characters.roomId, set: row });
      }
    });
  }
}

export class PgRoomAliasStorage implements RoomAliasStorage {
  constructor(private readonly db: Db) {}

  async load(): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    for (const r of await this.db.select({ key: rooms.pathKey, name: rooms.name }).from(rooms)) if (r.name) out.set(r.key, r.name);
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
    await this.db.update(rooms).set({ name: null, updatedAt: sql`now()` }).where(eq(rooms.pathKey, key));
    // A room with neither a name nor a character says nothing: drop it.
    await this.db.delete(rooms).where(sql`${rooms.pathKey} = ${key} and ${isNull(rooms.name)} and not exists (select 1 from ${characters} where ${characters.roomId} = ${rooms.id})`);
  }
}
