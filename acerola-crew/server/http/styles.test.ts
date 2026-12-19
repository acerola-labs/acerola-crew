// GET/POST /api/styles and DELETE /api/styles/:id: the local lock, validation, the limit and the round trip.
import { afterEach, describe, expect, it } from 'vitest';
import { StyleStore } from '../model/styles.module';
import { closeAll, startApi } from '../test/api-harness.util';

afterEach(closeAll);

const style = { name: 'Ana', look: 'f', seed: 42, parts: { hairStyle: 'bob' } };

async function start(opts: { terminal?: boolean; styles?: boolean } = {}) {
  const styles = new StyleStore();
  const { send } = await startApi({
    api: {
      terminal: opts.terminal ?? true,
      ...(opts.styles === false
        ? {}
        : { styles: { list: () => styles.list(), add: (b: unknown) => styles.add(b), remove: (id: string) => styles.remove(id) } }),
    },
  });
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
