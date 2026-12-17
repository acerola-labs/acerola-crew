// POST /api/accounts/rename and POST /api/engines/update: the local lock, validation and the effect on the snapshot.
import { afterEach, describe, expect, it } from 'vitest';
import { AccountNames, MemoryAccountNameStorage } from '../accounts/names.module';
import { EngineStore } from '../model/engines.module';
import { closeAll, startApi } from '../test/api-harness.util';

afterEach(closeAll);

async function start(opts: { terminal?: boolean } = {}) {
  const names = new AccountNames(new MemoryAccountNameStorage());
  const engines = new EngineStore();
  const harness = await startApi({
    accounts: { names },
    office: { engines: () => engines.list() },
    // The wiring server/main.ts does: the renames go through the account service and the engine store, and tell the office.
    api: ({ accounts, office }) => ({
      terminal: opts.terminal ?? true,
      renameAccount: (id, name) => accounts.rename(id, name),
      updateEngine: (id, patch) => {
        const engine = engines.update(id, patch);
        if (engine) office.markDirty();
        return engine;
      },
    }),
  });
  return {
    post: (path: string, body: unknown) => harness.send('POST', path, body),
    snapshot: harness.snapshot,
    accountId: harness.accountId,
  };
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
    for (const body of [
      { id: 'claude', name: '   ' },
      { id: 'claude', name: 'x'.repeat(25) },
      { id: 'claude', color: 'red' },
      { id: 'claude', color: '#fff' },
    ]) {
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
