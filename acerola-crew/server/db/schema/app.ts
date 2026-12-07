// Tables of the `app` schema. Column documentation lives in the migration (COMMENT ON), next to the DDL.
import { sql } from 'drizzle-orm';
import { bigint, check, jsonb, primaryKey, smallint, text, timestamp, unique, uuid, integer } from 'drizzle-orm/pg-core';
import type { AppearanceParts } from '../../../shared/appearance';
import { app } from './namespaces';

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow();

export const engines = app.table('engines', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  color: text('color').notNull(),
  /** Set once the object store exists (storage.files); until then the built-in icon of the engine is used. */
  iconFileId: uuid('icon_file_id'),
  position: integer('position').notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const accounts = app.table(
  'accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    engineId: text('engine_id')
      .notNull()
      .references(() => engines.id),
    externalKey: text('external_key').notNull(),
    name: text('name'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [unique('accounts_engine_key_unique').on(t.engineId, t.externalKey)],
);

export const rooms = app.table(
  'rooms',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    pathKey: text('path_key').notNull().unique(),
    path: text('path').notNull(),
    name: text('name'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [check('rooms_name_length', sql`${t.name} is null or char_length(${t.name}) between 1 and 40`)],
);

/** Columns every stored character look shares: name, gender of the sprite, seed and editor parts (versioned). */
const look = () => ({
  name: text('name').notNull(),
  look: text('look').notNull(),
  seed: bigint('seed', { mode: 'number' }).notNull(),
  parts: jsonb('parts').$type<AppearanceParts>().notNull().default({}),
  partsVersion: smallint('parts_version').notNull().default(1),
});

export const characters = app.table(
  'characters',
  {
    roomId: uuid('room_id')
      .primaryKey()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    ...look(),
    ownerSession: text('owner_session'),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check('characters_look_valid', sql`${t.look} in ('f', 'm')`)],
);

export const agentNames = app.table(
  'agent_names',
  {
    sessionKey: text('session_key').notNull(),
    ...look(),
    seed: bigint('seed', { mode: 'number' }),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ name: 'agent_names_pkey', columns: [t.sessionKey] }), check('agent_names_look_valid', sql`${t.look} in ('f', 'm')`)],
);

export const characterStyles = app.table(
  'character_styles',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ...look(),
    createdAt: createdAt(),
  },
  (t) => [check('character_styles_look_valid', sql`${t.look} in ('f', 'm')`)],
);
