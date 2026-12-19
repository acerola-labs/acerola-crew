import { describe, expect, it } from 'vitest';
import { clip, inner, lineAndDetail, marked, oneLine, prepare, shortLines } from './text.util';

describe('clip: cuts an already masked text', () => {
  it('keeps a text that fits', () => {
    expect(clip('abc', 10)).toEqual({ text: 'abc', truncated: false });
  });

  it('cuts at the character limit and trims the end', () => {
    expect(clip('abc def', 4)).toEqual({ text: 'abc', truncated: true });
  });

  it('cuts at the line limit, keeping the lines before it', () => {
    expect(clip('a\nb\nc\nd', 100, 2)).toEqual({ text: 'a\nb', truncated: true });
  });

  it('does not cut an emoji in half', () => {
    const text = `ab${String.fromCodePoint(0x1f600)}cd`;
    expect(clip(text, 3)).toEqual({ text: 'ab', truncated: true });
  });
});

describe('prepare, marked, oneLine', () => {
  it('prepare: removes ANSI colors, control characters and a progress bar overwritten by \\r', () => {
    expect(prepare('\u001b[31mred\u001b[0m\n10%\r50%\r100%\n', 100).text).toBe('red\n100%');
  });

  it('prepare: drops system reminders unless asked to keep them', () => {
    expect(prepare('a<system-reminder>x</system-reminder>b', 100).text).toBe('ab');
    expect(prepare('a<system-reminder>x</system-reminder>b', 100, Infinity, false).text).toBe('a<system-reminder>x</system-reminder>b');
  });

  it('marked: a cut text ends in a "…" line', () => {
    expect(marked({ text: 'abc', truncated: true })).toBe('abc\n…');
    expect(marked({ text: 'abc', truncated: false })).toBe('abc');
  });

  it('oneLine: the first non-empty line, with " …" when more follows', () => {
    expect(oneLine('\n\nfirst\nsecond', 50)).toBe('first …');
    expect(oneLine('only', 50)).toBe('only');
    expect(oneLine('   \n  ', 50)).toBe('');
  });
});

describe('small helpers', () => {
  it('shortLines: shortens a line that is too long', () => {
    expect(shortLines(`${'x'.repeat(500)}\nok`).split('\n')[0]).toHaveLength(401);
  });

  it('lineAndDetail: the whole text goes to the detail only when the line lost information', () => {
    expect(lineAndDetail('one')).toEqual({ line: 'one' });
    expect(lineAndDetail('one\ntwo')).toEqual({ line: 'one …', detail: 'one\ntwo' });
  });

  it('inner: the content of the first <tag>…</tag>', () => {
    expect(inner('<a>1</a><a>2</a>', 'a')).toBe('1');
    expect(inner('nothing', 'a')).toBeUndefined();
  });
});
