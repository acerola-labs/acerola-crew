// POST /api/accounts/rename and POST /api/engines/update: the local lock, validation and the effect on the snapshot.
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { AccountNames, MemoryAccountNameStorage } from '../accounts/names';
import { AccountsService } from '../accounts/service';
import { Hub } from './sse';
import { EngineStore } from '../model/engines';
import { NameStore } from '../model/names';
import { Office } from '../model/office';
import { tempDir } from '../test/fixtures';
import { createApiHandler } from './app';
import type { OfficeSnapshot } from '../../shared/types';

let cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  for (const c of cleanups.reverse()) await c();
  cleanups = [];
});

async function start(opts: { terminal?: boolean } = {}) {
  const tmp = tempDir();
  const dir = `${tmp.dir}/.claude-conta`;
  const names = new AccountNames(new MemoryAccountNameStorage());
  const engines = new EngineStore();
  const late: { office?: Office } = {};
  const accounts = new AccountsService({ dirs: [dir], home: tmp.dir, env: {}, names, onChange: () => late.office?.markDirty() });
  const office = new Office({
    names: new NameStore(null),
    version: 't',
    startedAt: Date.now(),
    accounts: (s) => accounts.list(s),
    engines: () => engines.list(),
    sources: () => [],
    accountName: (id) => accounts.displayName(id),
  });
  late.office = office;
  const hub = new Hub(office, { throttleMs: 10 });
  hub.start();
  const api = createApiHandler({
    office,
    hub,
    accounts,
    sources: () => [],
    version: 't',
    inDocker: false,
    terminal: opts.terminal ?? true,
    renameAccount: (id, name) => accounts.rename(id, name),
    updateEngine: (id, patch) => {
      const engine = engines.update(id, patch);
      if (engine) office.markDirty();
      return engine;
    },
  });
  const server = http.createServer((req, res) => {
    if (!api(req, res, new URL(req.url ?? '/', 'http://x'))) res.writeHead(404).end();
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  cleanups.push(
    () =>
      new Promise<void>((ok) => {
        hub.stop();
        server.closeAllConnections();
        server.close(() => ok());
      }),
    tmp.cleanup,
  );
  const post = (path: string, body: unknown) => fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const snapshot = async () => (await (await fetch(`${base}/api/snapshot`)).json()) as OfficeSnapshot;
  return { post, snapshot, accountId: '.claude-conta' };
}

describe('POST /api/accounts/rename', () => {
  it('names the account, shows it in the snapshot and goes back to the detected name when empty', async () => {
    const { post, snapshot, accountId } = await start();
    const detected = (await snapshot()).accounts[0].name;
    const res = await post('/api/accounts/rename', { id: accountId, name: '  Conta   do trabalho ' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ name: 'Conta do trabalho' });
    expect((await snapshot()).accounts[0].name).toBe('Conta do trabalho');

    const back = await post('/api/accounts/rename', { id: accountId, name: '' });
    expect(await back.json()).toEqual({ name: detected });
    expect((await snapshot()).accounts[0].name).toBe(detected);
  });

  it('answers 404 for an unknown account and 400 for a bad body', async () => {
    const { post } = await start();
    expect((await post('/api/accounts/rename', { id: 'nope', name: 'x' })).status).toBe(404);
    expect((await post('/api/accounts/rename', { id: 5 })).status).toBe(400);
  });

  it('is off when the terminal lock is off (the server is not local-only)', async () => {
    const { post, accountId } = await start({ terminal: false });
    expect((await post('/api/accounts/rename', { id: accountId, name: 'x' })).status).toBe(403);
  });
});

describe('POST /api/engines/update', () => {
  it('renames and recolors an engine, and the snapshot carries the new values', async () => {
    const { post, snapshot } = await start();
    expect((await snapshot()).engines?.map((e) => e.id)).toEqual(['claude', 'codex', 'opencode']);
    const res = await post('/api/engines/update', { id: 'codex', name: ' Codex  CLI ', color: '#AABBCC' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: 'codex', name: 'Codex CLI', color: '#aabbcc' });
    expect((await snapshot()).engines?.find((e) => e.id === 'codex')).toEqual({ id: 'codex', name: 'Codex CLI', color: '#aabbcc' });
  });

  it('rejects an empty name, a long name and a color that is not #rrggbb, changing nothing', async () => {
    const { post, snapshot } = await start();
    for (const body of [{ id: 'claude', name: '   ' }, { id: 'claude', name: 'x'.repeat(25) }, { id: 'claude', color: 'red' }, { id: 'claude', color: '#fff' }]) {
      expect((await post('/api/engines/update', body)).status, JSON.stringify(body)).toBe(400);
    }
    expect((await post('/api/engines/update', { id: 'claude' })).status).toBe(400);
    expect((await snapshot()).engines?.find((e) => e.id === 'claude')?.name).toBe('Claude Code');
  });

  it('answers 404 for an engine that does not exist and 403 when the server is not local-only', async () => {
    const a = await start();
    expect((await a.post('/api/engines/update', { id: 'nope', name: 'x' })).status).toBe(404);
    const b = await start({ terminal: false });
    expect((await b.post('/api/engines/update', { id: 'claude', name: 'x' })).status).toBe(403);
  });
});
