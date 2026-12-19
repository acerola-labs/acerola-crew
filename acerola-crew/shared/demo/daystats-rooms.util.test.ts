import { describe, expect, it } from 'vitest';
import { accountPicker, type DemoAccount } from './daystats-rooms.util';

const account = (id: string, codex = false): DemoAccount => ({ id, codex, meta: { name: id, short: id[0], color: '#000' } });

describe('accountPicker', () => {
  it('with Claude and Codex accounts: half to the first Claude, 30% to the last, 20% to Codex', () => {
    const pick = accountPicker([account('c1'), account('c2'), account('cx', true)]);
    expect(pick(0.49).id).toBe('c1');
    expect(pick(0.5).id).toBe('c2');
    expect(pick(0.79).id).toBe('c2');
    expect(pick(0.8).id).toBe('cx');
  });

  it('without Codex: 60% to the first account, the rest to the last', () => {
    const pick = accountPicker([account('c1'), account('c2')]);
    expect(pick(0.59).id).toBe('c1');
    expect(pick(0.6).id).toBe('c2');
  });
});
