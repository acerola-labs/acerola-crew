// Postgres implementation of the saved character styles.
import { asc, eq } from 'drizzle-orm';
import type { CharacterStyle, StyleStorage } from '../../model/styles.module';
import type { Db } from '../client.util';
import { characterStyles } from '../schema/all-tables.module';
import { PARTS_VERSION, readParts } from './parts.module';

/** Postgres-backed store of the saved character styles. */
export class PgStyleStorage implements StyleStorage {
  constructor(private readonly database: Db) {}

  async load(): Promise<CharacterStyle[]> {
    const rows = await this.database.select().from(characterStyles).orderBy(asc(characterStyles.createdAt), asc(characterStyles.id));
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      look: row.look === 'm' ? 'm' : 'f',
      seed: row.seed,
      parts: readParts(row.parts, row.partsVersion),
    }));
  }

  async insert(style: CharacterStyle): Promise<void> {
    await this.database
      .insert(characterStyles)
      .values({ id: style.id, name: style.name, look: style.look, seed: style.seed, parts: style.parts, partsVersion: PARTS_VERSION });
  }

  async remove(id: string): Promise<void> {
    await this.database.delete(characterStyles).where(eq(characterStyles.id, id));
  }
}
