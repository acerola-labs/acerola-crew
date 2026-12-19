import { afterEach, describe, expect, it, vi } from 'vitest';
import { deleteStyle, listStyles, saveStyle } from './styles.util';

const style = { id: 'abc', name: 'Ana', look: 'f' as const, seed: 42, parts: {} };

function stubFetch(res: Response | Error) {
  const fn = vi.fn(async () => {
    if (res instanceof Error) throw res;
    return res;
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

afterEach(() => vi.unstubAllGlobals());

describe('net/styles', () => {
  it('lists the styles', async () => {
    stubFetch(json({ styles: [style] }));
    expect(await listStyles()).toEqual([style]);
  });

  it('every write carries Content-Type JSON: the server guard refuses a write without it (415)', async () => {
    const save = stubFetch(json(style));
    expect(await saveStyle({ name: 'Ana', look: 'f', seed: 42, parts: {} })).toEqual(style);
    expect(save.mock.calls[0]).toEqual([
      '/api/styles',
      expect.objectContaining({ method: 'POST', headers: { 'Content-Type': 'application/json' } }),
    ]);

    const del = stubFetch(json({ ok: true }));
    expect(await deleteStyle('a/b')).toBeUndefined();
    expect(del.mock.calls[0]).toEqual([
      '/api/styles/a%2Fb',
      expect.objectContaining({ method: 'DELETE', headers: { 'Content-Type': 'application/json' } }),
    ]);
  });

  it('turns a failure into the message the server gave, or a generic one', async () => {
    stubFetch(json({ error: 'limite de estilos salvos atingido: apague algum' }, 409));
    expect(await saveStyle({ name: 'Ana', look: 'f', seed: 42, parts: {} })).toBe('limite de estilos salvos atingido: apague algum');
    stubFetch(new Response('boom', { status: 500 }));
    expect(await deleteStyle('abc')).toMatch(/500/);
    stubFetch(new Error('offline'));
    expect(typeof (await listStyles())).toBe('string');
  });
});
