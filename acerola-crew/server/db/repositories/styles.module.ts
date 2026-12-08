// Postgres implementation of the saved character styles.
import { asc, eq } from 'drizzle-orm';
import type { CharacterStyle, StyleStorage } from '../../model/styles.module';
import type { Db } from '../client.util';
import { characterStyles } from '../schema/all-tables.module';
import { PARTS_VERSION, readParts } from './parts.module';

export class PgStyleStorage implements StyleStorage {
  constructor(private readonly db: Db) {}

  async load(): Promise<CharacterStyle[]> {
    const rows = await this.db.select().from(characterStyles).orderBy(asc(characterStyles.createdAt), asc(characterStyles.id));
    return rows.map((r) => ({ id: r.id, name: r.name, look: r.look === 'm' ? 'm' : 'f', seed: r.seed, parts: readParts(r.parts, r.partsVersion) }));
  }

  async insert(style: CharacterStyle): Promise<void> {
    await this.db.insert(characterStyles).values({ id: style.id, name: style.name, look: style.look, seed: style.seed, parts: style.parts, partsVersion: PARTS_VERSION });
  }

  async remove(id: string): Promise<void> {
    await this.db.delete(characterStyles).where(eq(characterStyles.id, id));
  }
}
