// Tables of the `app` schema. Column documentation lives in the migration (COMMENT ON), next to the DDL.
import { sql } from 'drizzle-orm';
import { bigint, check, customType, index, jsonb, primaryKey, smallint, text, timestamp, unique, uuid, integer } from 'drizzle-orm/pg-core';
import type { AppearanceParts } from '../../../shared/appearance/appearance.module';
import { app } from './namespaces.data';
import { files } from './storage.data';

/**
 * Full-text search document of a row, kept by Postgres itself (a generated column): the words of what the user named,
 * in Portuguese and without telling accents apart ("jose" finds the accented spelling too).`crew_pt` is created in the migration that adds
 * these columns. Read it only through server/db/repositories/search.ts.
 */
const tsvector = customType<{ data: string }>({ dataType: () => 'tsvector' });
const searchOf = (expr: ReturnType<typeof sql>) => tsvector('search').generatedAlwaysAs(sql`to_tsvector('crew_pt', ${expr})`);

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow();

/** Engines the office shows (Claude Code, Codex, OpenCode): name, color and an optional uploaded icon. */
export const engines = app.table('engines', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  color: text('color').notNull(),
  /** Icon the user uploaded (storage.files); null: the built-in icon of the engine is used. */
  iconFileId: uuid('icon_file_id').references(() => files.id, { onDelete: 'set null' }),
  position: integer('position').notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Accounts of each engine (for example, a Claude Code or Codex profile), keyed by the external key. */
export const accounts = app.table(
  'accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    engineId: text('engine_id')
      .notNull()
      .references(() => engines.id),
    externalKey: text('external_key').notNull(),
    name: text('name'),
    search: searchOf(sql`coalesce(name, '')`),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    unique('accounts_engine_key_unique').on(table.engineId, table.externalKey),
    index('accounts_search_idx').using('gin', table.search),
  ],
);

/** Rooms: one per project folder, with the path key and an optional display name. */
export const rooms = app.table(
  'rooms',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    pathKey: text('path_key').notNull().unique(),
    path: text('path').notNull(),
    name: text('name'),
    // The folder (path_key has forward slashes only) is cut at its separators first: left alone, Postgres reads a path as one token.
    search: searchOf(sql`coalesce(name, '') || ' ' || regexp_replace(path_key, '[/:._-]+', ' ', 'g')`),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    check('rooms_name_length', sql`${table.name} is null or char_length(${table.name}) between 1 and 40`),
    index('rooms_search_idx').using('gin', table.search),
  ],
);

/** Columns every stored character look shares: name, gender of the sprite, seed and editor parts (versioned). */
const look = () => ({
  name: text('name').notNull(),
  look: text('look').notNull(),
  seed: bigint('seed', { mode: 'number' }).notNull(),
  parts: jsonb('parts').$type<AppearanceParts>().notNull().default({}),
  partsVersion: smallint('parts_version').notNull().default(1),
});

/** The character that lives in each room, with its look, name and editor parts. */
export const characters = app.table(
  'characters',
  {
    roomId: uuid('room_id')
      .primaryKey()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    ...look(),
    ownerSession: text('owner_session'),
    search: searchOf(sql`name`),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [check('characters_look_valid', sql`${table.look} in ('f', 'm')`), index('characters_search_idx').using('gin', table.search)],
);

/** Names given to agents, per session key, with the look of their character. */
export const agentNames = app.table(
  'agent_names',
  {
    sessionKey: text('session_key').notNull(),
    ...look(),
    seed: bigint('seed', { mode: 'number' }),
    search: searchOf(sql`name`),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ name: 'agent_names_pkey', columns: [table.sessionKey] }),
    check('agent_names_look_valid', sql`${table.look} in ('f', 'm')`),
    index('agent_names_search_idx').using('gin', table.search),
  ],
);

/** Saved character styles (look, name and parts) that can be reused. */
export const characterStyles = app.table(
  'character_styles',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...look(),
    search: searchOf(sql`name`),
    createdAt: createdAt(),
  },
  (table) => [
    check('character_styles_look_valid', sql`${table.look} in ('f', 'm')`),
    index('character_styles_search_idx').using('gin', table.search),
  ],
);
