// PUT/DELETE /api/brand/:name, PUT/DELETE/GET /api/engines/:id/icon, and the stored brand served from /assets/brand/.
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { setQuiet } from '../log.module';
import { EngineStore, MemoryEngineStorage } from '../model/engines.module';
import { BrandStore } from '../storage/brand.module';
import { EngineIcons } from '../storage/engine-icons.module';
import { FileStore, MemoryFileRegistry } from '../storage/file-store.module';
import { MemoryObjectStore } from '../storage/object-store.module';
import { closeAll, startApi } from '../test/api-harness.util';
import { fakePng, PNG_1X1, uploadBody } from '../test/png.module';
import { createBrandHandler } from './brand.module';

setQuiet(true);
afterEach(closeAll);

async function start(opts: { terminal?: boolean; files?: boolean } = {}) {
  const files = new FileStore(new MemoryObjectStore(), new MemoryFileRegistry());
  const brand = new BrandStore(files);
  const engines = new EngineStore(new MemoryEngineStorage());
  const harness = await startApi({
    office: { engines: () => engines.list() },
    api: ({ office }) => ({
      terminal: opts.terminal ?? true,
      ...(opts.files === false
        ? {}
        : {
            brand: { set: (n, png) => brand.set(n, png), remove: (n) => brand.remove(n) },
            engineIcons: new EngineIcons(files, engines, () => office.markDirty()),
          }),
    }),
  });
  return { ...harness, brand, engines };
}

describe('the brand', () => {
  it('PUT stores the PNG, DELETE goes back to the default, and a bad body is a 400', async () => {
    const { send, brand } = await start();
    const ok = await send('PUT', '/api/brand/logo', uploadBody(PNG_1X1));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ name: 'logo', bytes: PNG_1X1.length, width: 1, height: 1 });
    expect(brand.get('logo')?.body).toEqual(PNG_1X1);

    for (const body of [{ data: 'bm9wZQ==' }, { data: '' }, {}, uploadBody(fakePng(0, 5))])
      expect((await send('PUT', '/api/brand/logo', body)).status, JSON.stringify(body).slice(0, 30)).toBe(400);
    expect((await send('PUT', '/api/brand/logo', uploadBody(fakePng(10, 10, 2 * 1024 * 1024)))).status).toBeGreaterThanOrEqual(400);

    expect(await (await send('DELETE', '/api/brand/logo')).json()).toEqual({ removed: true });
    expect(await (await send('DELETE', '/api/brand/logo')).json()).toEqual({ removed: false });
    expect(brand.get('logo')).toBeUndefined();
  });

  it('knows only logo and signage, takes only PUT and DELETE, and needs the local lock', async () => {
    const { send } = await start();
    expect((await send('PUT', '/api/brand/favicon', uploadBody(PNG_1X1))).status).toBe(404);
    expect((await send('GET', '/api/brand/logo')).status).toBe(405);
    const locked = await start({ terminal: false });
    expect((await locked.send('PUT', '/api/brand/logo', uploadBody(PNG_1X1))).status).toBe(403);
    expect((await locked.send('DELETE', '/api/brand/logo')).status).toBe(403);
    const off = await start({ files: false });
    expect((await off.send('PUT', '/api/brand/logo', uploadBody(PNG_1X1))).status).toBe(404);
  });

  it('serves the stored PNG for the logo, the favicons and the signage, with an ETag that answers 304', async () => {
    const { brand } = await start();
    await brand.set('logo', PNG_1X1);
    const server = http.createServer((req, res) => {
      if (!createBrandHandler('/nao-existe', brand)(req, res, new URL(req.url ?? '/', 'http://x').pathname))
        res.writeHead(200).end('padrao');
    });
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      for (const name of ['logo-mark.png', 'favicon-32.png', 'icon-512.png', 'signage.png']) {
        const r = await fetch(`${base}/assets/brand/${name}`);
        expect(r.status, name).toBe(200);
        expect(r.headers.get('content-type'), name).toBe('image/png');
        expect(Buffer.from(await r.arrayBuffer()), name).toEqual(PNG_1X1);
      }
      const first = await fetch(`${base}/assets/brand/logo-mark.png`);
      const etag = first.headers.get('etag')!;
      expect(etag).toMatch(/^"[0-9a-f]{64}"$/);
      expect((await fetch(`${base}/assets/brand/logo-mark.png`, { headers: { 'If-None-Match': etag } })).status).toBe(304);
      expect(await (await fetch(`${base}/assets/manifest.json`)).text()).toBe('padrao');
    } finally {
      server.closeAllConnections();
      await new Promise<void>((ok) => server.close(() => ok()));
    }
  });
});

describe('the icon of an engine', () => {
  it('PUT stores it, the snapshot carries the URL, GET serves the bytes, DELETE removes it', async () => {
    const { send, snapshot, base } = await start();
    expect((await snapshot()).engines?.find((e) => e.id === 'codex')?.icon).toBeUndefined();
    expect((await send('GET', '/api/engines/codex/icon')).status).toBe(404);

    const put = await send('PUT', '/api/engines/codex/icon', uploadBody(PNG_1X1));
    expect(put.status).toBe(200);
    const url = ((await put.json()) as { icon: string }).icon;
    expect(url).toMatch(/^\/api\/engines\/codex\/icon\?v=[0-9a-f]{12}$/);
    expect((await snapshot()).engines?.find((e) => e.id === 'codex')?.icon).toBe(url);

    const got = await fetch(base + url);
    expect(got.status).toBe(200);
    expect(got.headers.get('content-type')).toBe('image/png');
    expect(Buffer.from(await got.arrayBuffer())).toEqual(PNG_1X1);
    const etag = got.headers.get('etag')!;
    expect((await fetch(base + url, { headers: { 'If-None-Match': etag } })).status).toBe(304);

    const del = await send('DELETE', '/api/engines/codex/icon');
    expect(del.status).toBe(200);
    expect(((await del.json()) as { icon?: string }).icon).toBeUndefined();
    expect((await snapshot()).engines?.find((e) => e.id === 'codex')?.icon).toBeUndefined();
    expect((await send('GET', '/api/engines/codex/icon')).status).toBe(404);
  });

  it('refuses a bad image, an unknown engine and a write without the local lock; reading needs no lock', async () => {
    const { send } = await start();
    expect((await send('PUT', '/api/engines/codex/icon', { data: 'bm9wZQ==' })).status).toBe(400);
    expect((await send('PUT', '/api/engines/codex/icon', uploadBody(fakePng(10, 10, 400 * 1024)))).status).toBeGreaterThanOrEqual(400);
    expect((await send('PUT', '/api/engines/nope/icon', uploadBody(PNG_1X1))).status).toBe(404);
    expect((await send('DELETE', '/api/engines/nope/icon')).status).toBe(404);
    expect((await send('POST', '/api/engines/codex/icon', {})).status).toBe(405);

    const locked = await start({ terminal: false });
    expect((await locked.send('PUT', '/api/engines/codex/icon', uploadBody(PNG_1X1))).status).toBe(403);
    expect((await locked.send('DELETE', '/api/engines/codex/icon')).status).toBe(403);
    expect((await locked.send('GET', '/api/engines/codex/icon')).status).toBe(404);

    const off = await start({ files: false });
    expect((await off.send('GET', '/api/engines/codex/icon')).status).toBe(404);
    expect((await off.send('PUT', '/api/engines/codex/icon', uploadBody(PNG_1X1))).status).toBe(404);
  });
});
