import { describe, expect, it } from 'vitest';
import { ackEntries, fetchResultOf, listResultOf, writeResultOf } from './ack.util';

describe('ackEntries', () => {
  it('the results of the body; anything that is not an object becomes an empty result', () => {
    expect(ackEntries({ results: [{ id: 'a' }, null, 3] })).toEqual([{ id: 'a' }, {}, {}]);
  });

  it('no results array = no entries', () => {
    expect(ackEntries(null)).toEqual([]);
    expect(ackEntries({ results: 'x' })).toEqual([]);
  });
});

describe('listResultOf', () => {
  it('keeps relative paths that do not look like secrets and flags a truncated list', () => {
    const result = listResultOf({ ok: true, files: ['a.ts', '/abs', '', 'x\0y', 5, '.env'], truncated: true });
    expect(result).toEqual({ files: ['a.ts'], truncated: true });
  });

  it('an error from the helper is cut to 200 characters, with status 404', () => {
    expect(listResultOf({ ok: false, error: 'e'.repeat(300) })).toEqual({ error: 'e'.repeat(200), status: 404 });
  });
});

describe('writeResultOf', () => {
  it('the absolute paths, when there is one per attachment', () => {
    expect(writeResultOf({ ok: true, paths: ['/a', '/b'] }, 2)).toEqual(['/a', '/b']);
  });

  it('a path count that does not match is an error', () => {
    expect(writeResultOf({ ok: true, paths: ['/a'] }, 2)).toHaveProperty('error');
    expect(writeResultOf({ ok: true, paths: ['relative'] }, 1)).toHaveProperty('error');
  });
});

describe('fetchResultOf', () => {
  it('decodes valid base64', () => {
    expect(fetchResultOf({ ok: true, data: Buffer.from('hi').toString('base64') })).toEqual({ data: Buffer.from('hi') });
  });

  it('anything else is a 404 with the helper error or the default one', () => {
    expect(fetchResultOf({ ok: true, data: '***' })).toMatchObject({ status: 404 });
    expect(fetchResultOf({ ok: false, error: 'gone' })).toEqual({ error: 'gone', status: 404 });
  });
});
