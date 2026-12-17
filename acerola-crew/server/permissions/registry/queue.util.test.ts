import { describe, expect, it } from 'vitest';
import type { PermissionRequestInfo } from '../../../shared/types.type';
import { oldestPerAgent, queuedBehind } from './queue.util';
import type { Pending } from './types.type';

function request(id: string, agentId: string, outcome?: Pending['outcome']): Pending {
  const info = { id, tool: 'Bash', title: id, text: id, icon: 'x', createdAt: 1, expiresAt: 2, input: 'secret' } as PermissionRequestInfo;
  return { info, agentId, sessionId: 's', signature: '', lastScanAt: 0, waiters: new Set(), idleSince: 0, outcome };
}

describe('oldestPerAgent', () => {
  it('the first open request of each agent, without input, with how many wait behind it', () => {
    const out = oldestPerAgent([request('a', 'x'), request('b', 'x'), request('c', 'y'), request('d', 'x')]);
    expect([...out.keys()]).toEqual(['x', 'y']);
    expect(out.get('x')).toMatchObject({ id: 'a', queued: 2 });
    expect(out.get('x')).not.toHaveProperty('input');
    expect(out.get('y')).not.toHaveProperty('queued');
  });

  it('decided requests do not count', () => {
    const out = oldestPerAgent([request('a', 'x', { status: 'released', reason: 'orphan' }), request('b', 'x')]);
    expect(out.get('x')).toMatchObject({ id: 'b' });
    expect(out.get('x')).not.toHaveProperty('queued');
  });
});

describe('queuedBehind', () => {
  it('counts the open requests of the same agent that arrived after this one', () => {
    const a = request('a', 'x');
    const all = [request('z', 'x'), a, request('b', 'x'), request('c', 'y'), request('d', 'x', { status: 'released', reason: 'gone' })];
    expect(queuedBehind(all, a)).toEqual({ queued: 1 });
    expect(queuedBehind(all, all[4])).toEqual({});
  });
});
