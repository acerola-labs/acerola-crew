// Integration test of the full-text search. Skipped without CREW_TEST_DATABASE_URL.
import { describe, expect, it } from 'vitest';
import { adminUrl, throwawayDatabase } from '../test-database.module';
import { PgSearch, toPrefixQuery } from './search.module';

describe('toPrefixQuery', () => {
  it('makes every word a required prefix and keeps only letters and digits', () => {
    expect(toPrefixQuery('loja virt')).toBe('loja:* & virt:*');
    expect(toPrefixQuery('  José  ')).toBe('José:*');
    expect(toPrefixQuery("a'b:c & d | !(e)")).toBe('a:* & b:* & c:* & d:* & e:*');
    expect(toPrefixQuery('ação 2026')).toBe('ação:* & 2026:*');
  });

  it('is null when no word is left, and caps the number and the length of words', () => {
    for (const text of ['', '   ', ':*&|!()', "'; --"]) expect(toPrefixQuery(text), text).toBeNull();
    expect(toPrefixQuery('a b c d e f g h i j')!.split(' & ')).toHaveLength(8);
    expect(toPrefixQuery('x'.repeat(100))).toBe(`${'x'.repeat(40)}:*`);
  });
});

describe.skipIf(!adminUrl)('full-text search in Postgres', () => {
  const database = throwawayDatabase();
  const search = () => new PgSearch(database.db);
  const sql = (text: string, params: unknown[] = []) => database.pool.query(text, params);

  it('finds what the user named, ignoring accents, case and word endings', async () => {
    const { rows } = await sql(
      "insert into app.rooms (path_key, path, name) values ('d:/p/projetos/loja', 'D:\\p\\projetos\\loja', 'Loja Virtual'), ('d:/p/blog', 'D:\\p\\blog', null) returning id, path_key",
    );
    const room = rows.find((r) => r.path_key === 'd:/p/projetos/loja').id as string;
    await sql("insert into app.characters (room_id, name, look, seed) values ($1, 'José Backend', 'm', 7)", [room]);
    await sql("insert into app.agent_names (session_key, name, look) values ('s1', 'Conceição', 'f')");
    await sql("insert into app.character_styles (name, look, seed) values ('Visão Noturna', 'f', 3)");
    await sql("insert into app.accounts (engine_id, external_key, name) values ('claude', '.claude', 'Conta do Trabalho')");

    const labels = async (q: string) => (await search().search(q)).map((h) => `${h.kind}:${h.label}`).sort();
    // accents and case
    expect(await labels('jose')).toEqual(['character:José Backend']);
    expect(await labels('CONCEICAO')).toEqual(['agent:Conceição']);
    expect(await labels('visao noturna')).toEqual(['style:Visão Noturna']);
    // word endings (the Portuguese stemmer): "projeto" finds the folder "projetos"
    expect(await labels('projeto')).toEqual(['room:Loja Virtual']);
    // prefixes while typing, and several words that must all match
    expect(await labels('proj')).toEqual(['room:Loja Virtual']);
    expect(await labels('loja virt')).toEqual(['room:Loja Virtual']);
    expect(await labels('trab')).toEqual(['account:Conta do Trabalho']);
    // a room with no name shows the folder name
    expect(await labels('blog')).toEqual(['room:blog']);
    // nothing matches
    expect(await labels('xyzzy')).toEqual([]);
    expect(await labels('loja blog')).toEqual([]);
  });

  it('tells where each hit lives', async () => {
    const hits = await search().search('jose');
    expect(hits).toEqual([expect.objectContaining({ kind: 'character', label: 'José Backend', detail: 'D:\\p\\projetos\\loja' })]);
    expect((await search().search('trabalho'))[0]).toMatchObject({ kind: 'account', id: '.claude', detail: 'claude' });
    expect((await search().search('visao'))[0].id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('keeps the search column in step when a row changes', async () => {
    await sql("update app.agent_names set name = 'Marina' where session_key = 's1'");
    expect(await search().search('conceicao')).toEqual([]);
    expect((await search().search('marin')).map((h) => h.label)).toEqual(['Marina']);
  });

  it('answers with nothing for an empty or hostile question, and honors the limit', async () => {
    for (const q of ['', '   ', ':*&|!()', "'; drop table app.rooms; --", '\\', 'a'.repeat(5_000)])
      expect(await search().search(q), q).toEqual([]);
    expect((await sql('select count(*)::int n from app.rooms')).rows[0].n).toBe(2);
    await sql("insert into app.agent_names (session_key, name, look) select 'x' || g, 'Teste ' || g, 'f' from generate_series(1, 30) g");
    expect(await search().search('teste', 5)).toHaveLength(5);
    expect(await search().search('teste', 0)).toHaveLength(1);
    expect(await search().search('teste', 10_000)).toHaveLength(30);
  });
});
