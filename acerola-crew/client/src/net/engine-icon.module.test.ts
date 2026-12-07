import { afterEach, describe, expect, it, vi } from 'vitest';
import { ENGINE_ICON_MAX_BYTES, removeEngineIcon, toBase64, uploadEngineIcon } from './engine-icon.module';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function stubFetch(res: Response | Error) {
  const fn = vi.fn(async (_url: string, _init?: RequestInit) => {
    if (res instanceof Error) throw res;
    return res;
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

afterEach(() => vi.unstubAllGlobals());

describe('net/engine-icon', () => {
  it('base64 matches btoa, including for a file bigger than one chunk', () => {
    const bytes = new Uint8Array(100_000).map((_, i) => i % 251);
    let binary = '';
    for (const b of bytes) binary += String.fromCharCode(b);
    expect(toBase64(bytes)).toBe(btoa(binary));
    expect(toBase64(new Uint8Array())).toBe('');
  });

  it('sends the PNG as JSON base64 (the server guard needs the JSON Content-Type)', async () => {
    const fn = stubFetch(json({ id: 'codex' }));
    const png = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/png' });
    expect(await uploadEngineIcon('codex', png)).toBeUndefined();
    const [url, init] = fn.mock.calls[0];
    expect(url).toBe('/api/engines/codex/icon');
    expect(init).toMatchObject({ method: 'PUT', headers: { 'Content-Type': 'application/json' } });
    expect(JSON.parse(init!.body as string)).toEqual({ data: 'AQIDBA==' });
  });

  it('refuses a file over the limit without calling the server', async () => {
    const fn = stubFetch(json({}));
    const big = new Blob([new Uint8Array(ENGINE_ICON_MAX_BYTES + 1)]);
    expect(await uploadEngineIcon('codex', big)).toMatch(/grande demais/);
    expect(fn).not.toHaveBeenCalled();
  });

  it('removing sends JSON too, and a failure becomes the message the server gave', async () => {
    const fn = stubFetch(json({}));
    expect(await removeEngineIcon('claude')).toBeUndefined();
    expect(fn.mock.calls[0]).toEqual([
      '/api/engines/claude/icon',
      expect.objectContaining({ method: 'DELETE', headers: { 'Content-Type': 'application/json' } }),
    ]);
    stubFetch(json({ error: 'só PNG é aceito' }, 400));
    expect(await uploadEngineIcon('claude', new Blob([new Uint8Array([1])]))).toBe('só PNG é aceito');
    stubFetch(new Response('boom', { status: 500 }));
    expect(await removeEngineIcon('claude')).toMatch(/500/);
    stubFetch(new Error('offline'));
    expect(typeof (await removeEngineIcon('claude'))).toBe('string');
  });
});
