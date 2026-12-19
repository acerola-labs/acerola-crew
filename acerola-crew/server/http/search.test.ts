// GET /api/search: the question reaches the search function as typed (trimmed to a sane size), the answer is {hits}.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SearchHit } from '../db/repositories/search.module';
import { closeAll, startApi } from '../test/api-harness.util';

afterEach(closeAll);

const hit: SearchHit = { kind: 'room', id: 'r1', label: 'Loja Virtual', detail: '/p/loja', rank: 0.5 };

describe('GET /api/search', () => {
  it('passes the question and the limit on and answers with the hits', async () => {
    const search = vi.fn(async (_text: string, _limit: number): Promise<SearchHit[]> => [hit]);
    const { send } = await startApi({ api: { search } });
    const res = await send('GET', '/api/search?q=' + encodeURIComponent('loja virt') + '&limit=5');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ hits: [hit] });
    expect(search).toHaveBeenCalledWith('loja virt', 5);
  });

  it('defaults the limit, cuts a very long question and treats a missing one as empty', async () => {
    const search = vi.fn(async (_text: string, _limit: number): Promise<SearchHit[]> => []);
    const { send } = await startApi({ api: { search } });
    await send('GET', '/api/search?q=abc&limit=nope');
    await send('GET', '/api/search?q=' + 'x'.repeat(500));
    await send('GET', '/api/search');
    expect(search.mock.calls.map(([q, limit]) => [q.length, limit])).toEqual([
      [3, 20],
      [200, 20],
      [0, 20],
    ]);
  });

  it('answers 500 when the search fails, 405 for a write and 404 when it is off', async () => {
    const { send } = await startApi({ api: { search: async () => Promise.reject(new Error('db down')) } });
    expect((await send('GET', '/api/search?q=a')).status).toBe(500);
    expect((await send('POST', '/api/search', {})).status).toBe(405);
    const off = await startApi();
    expect((await off.send('GET', '/api/search?q=a')).status).toBe(404);
  });
});
