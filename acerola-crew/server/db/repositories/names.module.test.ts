// Integration tests of the Postgres repositories and the importer. Skipped without CREW_TEST_DATABASE_URL (see the
// database test next to this folder); each run uses its own throwaway database.
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { AccountNames } from '../../accounts/names.module';
import { DEFAULT_ENGINES, EngineStore } from '../../model/engines.module';
import { NameStore } from '../../model/names.module';
import { RoomAliases } from '../../model/room-aliases.module';
import { EngineIcons } from '../../storage/engine-icons.module';
import { FileStore } from '../../storage/file-store.module';
import { MemoryObjectStore } from '../../storage/object-store.module';
import { PNG_1X1 } from '../../test/png.module';
import { importLegacyFiles } from '../import-legacy.util';
import { PgAccountNameStorage, PgEngineStorage } from './engines.module';
import { PgFileRegistry } from './files.module';
import { adminUrl, throwawayDatabase } from '../test-database.module';
import { PgNamesStorage, PgRoomAliasStorage } from './names.module';
import { readParts } from './parts.module';

const API = String.raw`D:\p\api`;

describe.skipIf(!adminUrl)('names and rooms in Postgres', () => {
  const database = throwawayDatabase();

  beforeEach(async () => {
    await database.pool.query('truncate app.characters, app.agent_names, app.rooms cascade');
  });

  it('starts with the three engines the app knows', async () => {
    const { rows } = await database.pool.query<{ id: string; name: string }>('select id, name from app.engines order by position');
    expect(rows).toEqual([
      { id: 'claude', name: 'Claude Code' },
      { id: 'codex', name: 'Codex' },
      { id: 'opencode', name: 'OpenCode' },
    ]);
  });

  it('keeps names, looks and room characters across a restart', async () => {
    const a = new NameStore(new PgNamesStorage(database.db));
    a.remember('s1', { name: 'Ana', look: 'f' }, { seed: 4_000_000_000, parts: { hairStyle: 'bob' } });
    a.remember('s2', { name: 'Bia', look: 'f' });
    a.setCharacter(API, { name: 'Zé', look: 'm', seed: 42, parts: { hairStyle: 'bob' }, owner: 's1' });
    await a.flush();

    const b = new NameStore(new PgNamesStorage(database.db));
    await b.load();
    expect(b.appearance('s1')).toEqual({ seed: 4_000_000_000, parts: { hairStyle: 'bob' } });
    expect(b.get('s2')).toEqual({ name: 'Bia', look: 'f' });
    expect(b.appearance('s2')).toBeUndefined();
    expect(b.character(API)).toMatchObject({ name: 'Zé', look: 'm', seed: 42, owner: 's1', parts: { hairStyle: 'bob' } });
  });

  it('forgets a name and clears a room character', async () => {
    const a = new NameStore(new PgNamesStorage(database.db));
    a.remember('s1', { name: 'Ana', look: 'f' });
    a.setCharacter('/p/api', { name: 'Zé', look: 'm', seed: 1 });
    await a.flush();
    a.forget('s1');
    a.clearCharacter('/p/api');
    await a.flush();
    const b = new NameStore(new PgNamesStorage(database.db));
    await b.load();
    expect(b.get('s1')).toBeUndefined();
    expect(b.character('/p/api')).toBeUndefined();
  });

  it('shares the room row between the room name and the character', async () => {
    const aliases = new RoomAliases(new PgRoomAliasStorage(database.db));
    aliases.set(API, 'API');
    await aliases.flush();
    const names = new NameStore(new PgNamesStorage(database.db));
    names.setCharacter(API, { name: 'Zé', look: 'm', seed: 1 });
    await names.flush();
    const { rows } = await database.pool.query('select * from app.rooms');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ path: API, path_key: 'd:/p/api', name: 'API' });

    // Clearing the name keeps the room while the character is there.
    aliases.set(API, '');
    await aliases.flush();
    expect((await database.pool.query('select 1 from app.rooms')).rowCount).toBe(1);
    const again = new RoomAliases(new PgRoomAliasStorage(database.db));
    await again.load();
    expect(again.get(API)).toBeUndefined();
    const other = new NameStore(new PgNamesStorage(database.db));
    await other.load();
    expect(other.character(API)?.name).toBe('Zé');
  });

  it('drops a room that has neither a name nor a character', async () => {
    const aliases = new RoomAliases(new PgRoomAliasStorage(database.db));
    aliases.set('/p/web', 'Web');
    aliases.set('/p/web', '');
    await aliases.flush();
    expect((await database.pool.query('select 1 from app.rooms')).rowCount).toBe(0);
  });

  it('imports names.json and rooms.json once, then renames them', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'crew-import-'));
    try {
      const at = 1_700_000_000_000;
      writeFileSync(
        join(dir, 'names.json'),
        JSON.stringify({
          version: 1,
          names: { s1: { name: 'Marina', look: 'f', seed: 7, at } },
          rooms: { [String.raw`d:\p\api`]: { name: 'Zé', look: 'm', seed: 42, owner: 's1', at } },
        }),
      );
      writeFileSync(join(dir, 'rooms.json'), JSON.stringify({ version: 1, aliases: { [API]: 'API', '/p/web': 'Web' } }));

      expect(await importLegacyFiles(database.db, dir)).toEqual({ names: 1, characters: 1, aliases: 2, statsDays: 0, timelineDays: 0 });
      expect(existsSync(join(dir, 'names.json'))).toBe(false);
      expect(existsSync(join(dir, 'names.json.imported'))).toBe(true);
      expect(existsSync(join(dir, 'rooms.json.imported'))).toBe(true);

      const names = new NameStore(new PgNamesStorage(database.db));
      await names.load();
      expect(names.get('s1')).toEqual({ name: 'Marina', look: 'f' });
      expect(names.character(API)).toMatchObject({ name: 'Zé', owner: 's1' });
      const aliases = new RoomAliases(new PgRoomAliasStorage(database.db));
      await aliases.load();
      expect(aliases.get(API)).toBe('API');
      expect(aliases.get('/p/web')).toBe('Web');

      // Second boot: nothing left to import.
      expect(await importLegacyFiles(database.db, dir)).toEqual({ names: 0, characters: 0, aliases: 0, statsDays: 0, timelineDays: 0 });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('imports from every folder it is given (the data folder and ~/.crew), and a folder that is missing or repeated is harmless', async () => {
    const data = mkdtempSync(join(tmpdir(), 'crew-import-data-'));
    const home = mkdtempSync(join(tmpdir(), 'crew-import-home-'));
    try {
      writeFileSync(join(data, 'rooms.json'), JSON.stringify({ version: 1, aliases: { '/p/web': 'Web' } }));
      writeFileSync(
        join(home, 'names.json'),
        JSON.stringify({ version: 1, names: { s9: { name: 'Nina', look: 'f', seed: 9, at: 1_700_000_000_000 } } }),
      );

      const result = await importLegacyFiles(database.db, [data, join(home, 'nao-existe'), home, data]);
      expect(result).toEqual({ names: 1, characters: 0, aliases: 1, statsDays: 0, timelineDays: 0 });
      expect(existsSync(join(data, 'rooms.json.imported'))).toBe(true);
      expect(existsSync(join(home, 'names.json.imported'))).toBe(true);
      const names = new NameStore(new PgNamesStorage(database.db));
      await names.load();
      expect(names.get('s9')).toEqual({ name: 'Nina', look: 'f' });
    } finally {
      rmSync(data, { recursive: true, force: true });
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('leaves an unreadable file where it is', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'crew-import-'));
    try {
      writeFileSync(join(dir, 'names.json'), '{ not json');
      expect(await importLegacyFiles(database.db, dir)).toEqual({ names: 0, characters: 0, aliases: 0, statsDays: 0, timelineDays: 0 });
      expect(existsSync(join(dir, 'names.json'))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe.skipIf(!adminUrl)('engines and account names in Postgres', () => {
  const database = throwawayDatabase();

  it('keeps the name and color of an engine across a restart, and the built-in list matches the migration', async () => {
    expect((await new PgEngineStorage(database.db).load()).map((e) => e.id)).toEqual(DEFAULT_ENGINES.map((e) => e.id));
    expect(await new PgEngineStorage(database.db).load()).toEqual(DEFAULT_ENGINES);

    const a = new EngineStore(new PgEngineStorage(database.db));
    a.update('codex', { name: 'Codex CLI', color: '#112233' });
    await a.flush();
    const b = new EngineStore(new PgEngineStorage(database.db));
    await b.load();
    expect(b.get('codex')).toEqual({ id: 'codex', name: 'Codex CLI', color: '#112233' });
    expect(b.get('claude')?.name).toBe('Claude Code');
  });

  it('keeps the icon of an engine across a restart (a file in storage.files), and removing it goes back to the built-in one', async () => {
    const objects = new MemoryObjectStore();
    const files = new FileStore(objects, new PgFileRegistry(database.db));
    const a = new EngineStore(new PgEngineStorage(database.db));
    await a.load();
    const icons = new EngineIcons(files, a, () => {});
    const info = await icons.set('opencode', PNG_1X1);
    await a.flush();
    expect(info?.icon).toMatch(/^\/api\/engines\/opencode\/icon\?v=[0-9a-f]{12}$/);

    const b = new EngineStore(new PgEngineStorage(database.db));
    await b.load();
    expect(b.get('opencode')?.icon).toBe(info?.icon);
    expect((await new EngineIcons(files, b, () => {}).read('opencode'))?.body).toEqual(PNG_1X1);
    expect(b.get('claude')?.icon).toBeUndefined();

    await new EngineIcons(files, b, () => {}).remove('opencode');
    await b.flush();
    const c = new EngineStore(new PgEngineStorage(database.db));
    await c.load();
    expect(c.get('opencode')?.icon).toBeUndefined();
    expect((await database.pool.query('select 1 from storage.files')).rowCount).toBe(0);
  });

  it('deleting a file the engine points to leaves the engine on the built-in icon (ON DELETE SET NULL)', async () => {
    const files = new FileStore(new MemoryObjectStore(), new PgFileRegistry(database.db));
    const a = new EngineStore(new PgEngineStorage(database.db));
    await a.load();
    await new EngineIcons(files, a, () => {}).set('claude', PNG_1X1);
    await a.flush();
    await database.pool.query('delete from storage.files');
    const b = new EngineStore(new PgEngineStorage(database.db));
    await b.load();
    expect(b.get('claude')?.icon).toBeUndefined();
  });

  it('keeps the name chosen for an account, and clearing it goes back to the detected one', async () => {
    const a = new AccountNames(new PgAccountNameStorage(database.db));
    a.set('.claude', 'claude', 'Conta do trabalho');
    a.set('.codex', 'codex', 'Codex pessoal');
    await a.flush();
    const b = new AccountNames(new PgAccountNameStorage(database.db));
    await b.load();
    expect(b.get('.claude')).toBe('Conta do trabalho');
    expect(b.get('.codex')).toBe('Codex pessoal');

    b.set('.claude', 'claude', '');
    await b.flush();
    const c = new AccountNames(new PgAccountNameStorage(database.db));
    await c.load();
    expect(c.get('.claude')).toBeUndefined();
    expect(c.get('.codex')).toBe('Codex pessoal');
    const { rows } = await database.pool.query('select engine_id, external_key from app.accounts order by external_key');
    expect(rows).toEqual([
      { engine_id: 'claude', external_key: '.claude' },
      { engine_id: 'codex', external_key: '.codex' },
    ]);
  });
});

describe('readParts', () => {
  it('reads the current shape and drops what does not validate', () => {
    expect(readParts({ hairStyle: 'bob' }, 1)).toEqual({ hairStyle: 'bob' });
    expect(readParts({ skin: 'red' }, 1)).toEqual({});
    expect(readParts('x', 1)).toEqual({});
  });

  it('a version with no upgrade step reads as no parts instead of guessing', () => {
    expect(readParts({ hairStyle: 'bob' }, 0)).toEqual({});
  });
});
