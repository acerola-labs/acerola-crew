import { describe, expect, it } from 'vitest';
import { parseAppend, parseInit, sanitizeEntries } from './terminal-parse.util';

describe('sanitizeEntries', () => {
  it('keeps each kind only with the fields it needs', () => {
    const raw = [
      { kind: 'user', id: '1', at: 0, text: 'oi' },
      { kind: 'user', id: '2', at: 0 },
      { kind: 'thinking', id: '3', at: 0 },
      { kind: 'thinking', id: '4', at: 0, text: 5 },
      { kind: 'tool', id: '5', at: 0, title: 'Bash(ls)' },
      { kind: 'tool', id: '6', at: 0 },
      { kind: 'result', id: '7', at: 0, toolUseId: 't', text: '' },
      { kind: 'result', id: '8', at: 0, text: 'x' },
      { kind: 'system', id: '9', at: 0, text: 'aviso' },
    ];
    expect(sanitizeEntries(raw).map((entry) => entry.id)).toEqual(['1', '3', '5', '7', '9']);
  });

  it('ignores unknown kinds (even names that exist on every object), a missing id and non-lists', () => {
    expect(
      sanitizeEntries([
        { kind: 'constructor', id: 'a', text: 'x' },
        { kind: 'nope', id: 'b', text: 'x' },
        { kind: 'user', text: 'x' },
        null,
        'x',
      ]),
    ).toEqual([]);
    expect(sanitizeEntries({ kind: 'user' })).toEqual([]);
  });
});

describe('parseInit and parseAppend', () => {
  it('read the JSON of the events and reject what is not a conversation', () => {
    const entries = [{ kind: 'user', id: '1', at: 0, text: 'oi' }];
    expect(parseInit(JSON.stringify({ agentId: 'a', entries, truncated: true }))).toEqual({ agentId: 'a', entries, truncated: true });
    expect(parseInit(JSON.stringify({ entries: 3 }))).toEqual({ agentId: '', entries: [], truncated: false });
    expect(parseInit('not json')).toBeNull();
    expect(parseInit(JSON.stringify([1]))).toBeNull();
    expect(parseInit(undefined)).toBeNull();
    expect(parseAppend(JSON.stringify(entries))).toEqual(entries);
    expect(parseAppend('{')).toEqual([]);
  });
});
