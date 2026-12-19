import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { callSignature, scanToolCall } from './transcript.module';

describe('callSignature', () => {
  it('uses only the main argument of known tools', () => {
    expect(callSignature('Bash', { command: 'ls', description: 'x' })).toBe('Bash|ls');
    expect(callSignature('Read', { file_path: '/a' })).toBe('Read|/a');
    expect(callSignature('NotebookEdit', { notebook_path: '/n.ipynb' })).toBe('NotebookEdit|/n.ipynb');
    expect(callSignature('LS', { path: '/d' })).toBe('LS|/d');
    expect(callSignature('WebFetch', { url: 'u', prompt: 'p' })).toBe('WebFetch|u');
    expect(callSignature('WebSearch', { query: 'q' })).toBe('WebSearch|q');
    expect(callSignature('Grep', { pattern: 'p', path: '/x' })).toBe('Grep|p|/x');
    expect(callSignature('Glob', { pattern: 'p' })).toBe('Glob|p|');
  });

  it('uses sorted and cut arguments for other tools', () => {
    expect(callSignature('Other', { b: 1, a: 'x' })).toBe('Other|{"a":"x","b":1}');
    expect(callSignature('Other', 'nope')).toBe('Other|{}');
    expect(callSignature('constructor', { a: 1 })).toBe('constructor|{"a":1}');
    expect(callSignature('Bash', { command: 'y'.repeat(2500) })).toBe(`Bash|${'y'.repeat(2000)}`);
  });
});

describe('scanToolCall', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'transcript-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const use = (id: string, command: string, timestamp: string) =>
    JSON.stringify({ timestamp, message: { content: [{ type: 'tool_use', id, name: 'Bash', input: { command } }] } });
  const result = (id: string) => JSON.stringify({ message: { content: [{ type: 'tool_result', tool_use_id: id }] } });
  const request = { tool: 'Bash', signature: 'Bash|ls', createdAt: Date.parse('2026-01-01T00:10:00Z') };

  it('finds the most recent call without result', () => {
    const file = join(dir, 't.jsonl');
    writeFileSync(
      file,
      [use('a', 'ls', '2026-01-01T00:09:00Z'), use('b', 'ls', '2026-01-01T00:09:30Z'), 'not json', '{"x":"tool_use"}'].join('\n'),
    );
    expect(scanToolCall(file, request)).toEqual({ toolUseId: 'b', answered: false });
  });

  it('skips calls that already have a result and ignores calls too old', () => {
    const file = join(dir, 't.jsonl');
    writeFileSync(file, [use('a', 'ls', '2026-01-01T00:09:00Z'), use('b', 'ls', '2026-01-01T00:09:30Z'), result('b')].join('\n'));
    expect(scanToolCall(file, request)).toEqual({ toolUseId: 'a', answered: false });
    writeFileSync(file, use('old', 'ls', '2025-12-31T00:00:00Z'));
    expect(scanToolCall(file, request)).toEqual({ answered: false });
  });

  it('with a known id only checks the result', () => {
    const file = join(dir, 't.jsonl');
    writeFileSync(file, [use('a', 'ls', '2026-01-01T00:09:00Z'), result('a')].join('\n'));
    expect(scanToolCall(file, { ...request, knownId: 'a' })).toEqual({ toolUseId: 'a', answered: true });
    expect(scanToolCall(file, { ...request, knownId: 'z' })).toEqual({ toolUseId: 'z', answered: false });
  });
});
