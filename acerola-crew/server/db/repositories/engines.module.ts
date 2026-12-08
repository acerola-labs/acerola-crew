// Postgres implementation of the engine list and of the account names chosen by the user.
import { asc, eq, isNotNull, sql } from 'drizzle-orm';
import { AccountNames, type AccountNameStorage } from '../../accounts/names.module';
import type { EnginePatch, EngineRecord, EngineStorage } from '../../model/engines.module';
import type { Provider } from '../../../shared/types.type';
import type { Db } from '../client.util';
import { accounts, engines, files } from '../schema/all-tables.module';

/** Postgres storage of the engine list (name, color and icon of each provider). */
export class PgEngineStorage implements EngineStorage {
  constructor(private readonly database: Db) {}

  async load(): Promise<EngineRecord[]> {
    const rows = await this.database
      .select({ e: engines, sha: files.sha256 })
      .from(engines)
      .leftJoin(files, eq(files.id, engines.iconFileId))
      .orderBy(asc(engines.position));
    return rows.map(({ e: engine, sha }) => ({
      id: engine.id as Provider,
      name: engine.name,
      color: engine.color,
      ...(engine.iconFileId && sha ? { icon: { fileId: engine.iconFileId, sha256: sha } } : {}),
    }));
  }

  async setIcon(id: Provider, fileId: string | null): Promise<void> {
    await this.database
      .update(engines)
      .set({ iconFileId: fileId, updatedAt: sql`now()` })
      .where(eq(engines.id, id));
  }

  async update(id: Provider, patch: EnginePatch): Promise<void> {
    await this.database
      .update(engines)
      .set({ ...patch, updatedAt: sql`now()` })
      .where(eq(engines.id, id));
  }
}

/** Postgres storage of the account names chosen by the user. */
export class PgAccountNameStorage implements AccountNameStorage {
  constructor(private readonly database: Db) {}

  async load(): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    for (const row of await this.database
      .select({ key: accounts.externalKey, name: accounts.name })
      .from(accounts)
      .where(isNotNull(accounts.name)))
      if (row.name) out.set(row.key, row.name);
    return out;
  }

  async save(id: string, provider: Provider, name: string | null): Promise<void> {
    await this.database
      .insert(accounts)
      .values({ engineId: provider, externalKey: id, name })
      .onConflictDoUpdate({ target: [accounts.engineId, accounts.externalKey], set: { name, updatedAt: sql`now()` } });
  }
}

export { AccountNames };
