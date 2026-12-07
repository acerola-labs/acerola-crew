// GET/POST /api/styles and DELETE /api/styles/:id: the local lock, validation, the limit and the round trip.
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { AccountsService } from '../accounts/service';
import { NameStore } from '../model/names';
import { Office } from '../model/office';
import { StyleStore } from '../model/styles';
import { tempDir } from '../test/fixtures';
import { createApiHandler } from './app';
import { Hub } from './sse';

let cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  for (const c of cleanups.reverse()) await c();
  cleanups = [];
});

const style = { name: 'Ana', look: 'f', seed: 42, parts: { hairStyle: 'bob' } };

async function start(opts: { terminal?: boolean; styles?: boolean } = {}) {
  const tmp = tempDir();
  const styles = new StyleStore();
  const late: { office?: Office } = {};
  const accounts = new AccountsService({ dirs: [`${tmp.dir}/.claude`], home: tmp.dir, env: {}, onChange: () => late.office?.markDirty() });
  const office = new Office({ names: new NameStore(null), version: 't', startedAt: Date.now(), accounts: (s) => accounts.list(s), sources: () => [], accountName: () => undefined });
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
    ...(opts.styles === false ? {} : { styles: { list: () => styles.list(), add: (b: unknown) => styles.add(b), remove: (id: string) => styles.remove(id) } }),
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
  const send = (method: string, path: string, body?: unknown) =>
    fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { send };
}

describe('/api/styles', () => {
  it('saves, lists and deletes a style', async () => {
    const { send } = await start();
    expect(await (await send('GET', '/api/styles')).json()).toEqual({ styles: [] });
    const saved = (await (await send('POST', '/api/styles', style)).json()) as { id: string; name: string };
    expect(saved).toMatchObject(style);
    expect(saved.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(((await (await send('GET', '/api/styles')).json()) as { styles: unknown[] }).styles).toHaveLength(1);
    expect((await send('DELETE', `/api/styles/${saved.id}`)).status).toBe(200);
    expect((await send('DELETE', `/api/styles/${saved.id}`)).status).toBe(404);
    expect(await (await send('GET', '/api/styles')).json()).toEqual({ styles: [] });
  });

  it('answers 400 for an invalid style and 405 for a wrong method', async () => {
    const { send } = await start();
    expect((await send('POST', '/api/styles', { ...style, look: 'x' })).status).toBe(400);
    expect((await send('POST', '/api/styles', { ...style, parts: { skin: 'red' } })).status).toBe(400);
    expect((await send('PUT', '/api/styles', style)).status).toBe(405);
    expect((await send('GET', '/api/styles/abc')).status).toBe(405);
  });

  it('answers 409 at the limit', async () => {
    const { send } = await start();
    for (let i = 0; i < 60; i++) expect((await send('POST', '/api/styles', { ...style, name: `S${i}` })).status).toBe(200);
    expect((await send('POST', '/api/styles', style)).status).toBe(409);
  });

  it('lists to anyone but only changes with the local lock on', async () => {
    const { send } = await start({ terminal: false });
    expect((await send('GET', '/api/styles')).status).toBe(200);
    expect((await send('POST', '/api/styles', style)).status).toBe(403);
    expect((await send('DELETE', '/api/styles/abc')).status).toBe(403);
  });

  it('is off (404) when the server was not given the styles', async () => {
    const { send } = await start({ styles: false });
    expect((await send('GET', '/api/styles')).status).toBe(404);
  });
});
