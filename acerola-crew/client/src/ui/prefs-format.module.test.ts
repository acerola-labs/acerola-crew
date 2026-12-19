// The saved format of the preferences ('crew:prefs'): the exact JSON written and how old or damaged values are read back.
import { describe, expect, it } from 'vitest';
import { DEFAULT_PREFS, loadPrefs, PREFS_KEY, sanitizePrefs, savePrefs } from './prefs.module';

const KEY_ORDER = [
  'showNames',
  'bubbles',
  'liveliness',
  'daylight',
  'theme',
  'coreLayout',
  'powerSave',
  'sound',
  'sounds',
  'browserNotifications',
  'quotaAlerts',
  'sidebarOpen',
  'feedOpen',
  'termTasksOpen',
  'hiddenAccounts',
  'dismissedAgents',
  'worldVisitNotify',
];

describe('prefs saved format', () => {
  it('writes the keys in a fixed order', () => {
    const written = new Map<string, string>();
    savePrefs({ getItem: () => null, setItem: (key, value) => void written.set(key, value) }, sanitizePrefs(null));
    const saved = written.get(PREFS_KEY) ?? '';
    expect(Object.keys(JSON.parse(saved))).toEqual(KEY_ORDER);
    expect(saved).toBe(JSON.stringify(DEFAULT_PREFS));
  });

  it('reads the legacy dayNight switch and drops invalid values', () => {
    const raw = {
      dayNight: false,
      bubbles: 'nope',
      hiddenAccounts: ['a', 1, 'b'],
      dismissedAgents: [{ id: 'x', at: 5 }, { id: '', at: 1 }, { id: 'y', at: 'z' }, null],
    };
    const prefs = sanitizePrefs(raw);
    expect(prefs.daylight).toBe('day');
    expect(prefs.bubbles).toBe(DEFAULT_PREFS.bubbles);
    expect(prefs.hiddenAccounts).toEqual(['a', 'b']);
    expect(prefs.dismissedAgents).toEqual([{ id: 'x', at: 5 }]);
    expect(sanitizePrefs({ daylight: 'night', dayNight: false }).daylight).toBe('night');
  });

  it('caps the lists and survives bad storage', () => {
    const many = Array.from({ length: 80 }, (_, index) => ({ id: `a${index}`, at: index }));
    expect(sanitizePrefs({ dismissedAgents: many }).dismissedAgents).toEqual(many.slice(-50));
    expect(sanitizePrefs({ hiddenAccounts: Array.from({ length: 30 }, (_, index) => `h${index}`) }).hiddenAccounts).toHaveLength(20);
    expect(loadPrefs({ getItem: () => '{bad', setItem: () => {} })).toEqual(DEFAULT_PREFS);
    expect(loadPrefs(null)).toEqual(DEFAULT_PREFS);
  });
});
