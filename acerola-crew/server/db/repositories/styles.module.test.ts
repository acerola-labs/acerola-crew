// Integration test of the saved styles in Postgres. Skipped without CREW_TEST_DATABASE_URL.
import { describe, expect, it } from 'vitest';
import { StyleStore } from '../../model/styles.module';
import { adminUrl, throwawayDatabase } from '../test-database.module';
import { PgStyleStorage } from './styles.module';

describe.skipIf(!adminUrl)('character styles in Postgres', () => {
  const database = throwawayDatabase();

  it('keeps the styles across a restart, in the order they were saved, and a delete sticks', async () => {
    const a = new StyleStore(new PgStyleStorage(database.db));
    const first = a.add({ name: 'Ana', look: 'f', seed: 4_000_000_000, parts: { hairStyle: 'bob' } });
    await a.flush();
    const second = a.add({ name: 'Bia', look: 'm', seed: 7, parts: {} });
    await a.flush();

    const b = new StyleStore(new PgStyleStorage(database.db));
    await b.load();
    expect(b.list()).toEqual([first, second]);

    b.remove(first.id);
    await b.flush();
    const c = new StyleStore(new PgStyleStorage(database.db));
    await c.load();
    expect(c.list()).toEqual([second]);
    expect((await database.pool.query<{ parts_version: number }>('select parts_version from app.character_styles')).rows).toEqual([
      { parts_version: 1 },
    ]);
  });
});
