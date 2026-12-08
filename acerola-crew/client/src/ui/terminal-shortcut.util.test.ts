import { describe, expect, it } from 'vitest';
import { terminalShortcut } from './terminal-shortcut.util';

const key = (name: string, mods: Partial<Record<'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey', boolean>> = {}) => ({
  key: name,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
});

describe('terminalShortcut', () => {
  it('Ctrl or Cmd + F opens the search, Shift or Alt cancel it', () => {
    expect(terminalShortcut(key('f', { ctrlKey: true }), false)).toBe('find');
    expect(terminalShortcut(key('F', { metaKey: true }), true)).toBe('find');
    expect(terminalShortcut(key('f', { ctrlKey: true, shiftKey: true }), false)).toBeNull();
    expect(terminalShortcut(key('f', { ctrlKey: true, altKey: true }), false)).toBeNull();
    expect(terminalShortcut(key('f'), false)).toBeNull();
  });

  it('Ctrl or Cmd + G steps through the results only while the search is open', () => {
    expect(terminalShortcut(key('g', { ctrlKey: true }), true)).toBe('step');
    expect(terminalShortcut(key('g', { metaKey: true, shiftKey: true }), true)).toBe('step');
    expect(terminalShortcut(key('g', { ctrlKey: true }), false)).toBeNull();
  });

  it('only a plain Esc is the escape shortcut', () => {
    expect(terminalShortcut(key('Escape'), false)).toBe('escape');
    expect(terminalShortcut(key('Escape', { shiftKey: true }), false)).toBe('escape');
    expect(terminalShortcut(key('Escape', { ctrlKey: true }), false)).toBeNull();
    expect(terminalShortcut(key('Escape', { altKey: true }), false)).toBeNull();
  });
});
