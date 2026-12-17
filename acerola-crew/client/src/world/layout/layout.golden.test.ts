/// <reference types="node" />
// Regression net for the building layout. A grid of buildings (core format x column count x room seeds), exteriors and slot shells
// is generated and fingerprinted (FNV-1a over a key-sorted JSON dump); the fingerprints are compared with the ones recorded in
// layout.golden.json. A refactor of the layout modules must leave all of them untouched. When the layout changes ON PURPOSE:
//
//   UPDATE_GOLDEN=1 npx vitest run client/src/world/layout/layout.golden.test.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import type { RoomTheme } from '../../art/api.type';
import type { CoreLayout } from '../api.module';
import { setCoreLayout } from '../constants.data';
import { assembleBuilding } from './building.util';
import { layoutExterior, slotShell } from './exterior.module';
import { columnsFor } from './geometry.util';
import { layoutProjectRoom, roomVariant } from './room/room.util';

const GOLDEN_FILE = join(dirname(fileURLToPath(import.meta.url)), 'layout.golden.json');
const HASH_WIDTH = 8;
const CORE_LAYOUTS: CoreLayout[] = ['full', 'compact'];
const SLOT_SETS = [
  [],
  [0],
  [1],
  [0, 1],
  [0, 1, 2, 3],
  [0, 1, 2, 3, 4, 7],
  [5],
  [2, 11],
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
];
const SEEDS = [1, 77, 1000, 123456789, 0xdeadbeef];
const THEMES: RoomTheme[] = [
  {
    carpet: '#4f6d8f',
    carpet2: '#486685',
    wall: { base: '#e6e2da', trim: '#9a8f80', pattern: 'plain' },
    accent: '#3f7fd8',
    deskVariant: 'wood',
    chairVariant: 'black',
  },
  {
    carpet: '#8f4f6d',
    carpet2: '#854866',
    wall: { base: '#dde6da', trim: '#808f9a', pattern: 'wood_panel' },
    accent: '#d83f7f',
    deskVariant: 'white',
    chairVariant: 'red',
  },
];

interface GoldenFile {
  count: number;
  hashes: string;
}

/** JSON with the keys of every object sorted, so that the order fields were built in does not matter. */
function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, item) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item as object).sort(([a], [b]) => (a < b ? -1 : 1)))
      : item,
  );
}

/** FNV-1a (32-bit) over a text. */
function fingerprint(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(HASH_WIDTH, '0');
}

interface Case {
  label: string;
  dump: () => unknown;
}

function buildingCases(): Case[] {
  const cases: Case[] = [];
  for (const core of CORE_LAYOUTS) {
    for (const slots of SLOT_SETS) {
      for (const [themeIndex, theme] of THEMES.entries()) {
        const seed = SEEDS[(slots.length + themeIndex) % SEEDS.length];
        cases.push({
          label: `building ${core} slots=[${slots}] theme=${themeIndex} seed=${seed}`,
          dump: () => {
            setCoreLayout(core);
            const rooms = slots.map((slot) => layoutProjectRoom({ id: `/proj/${slot}`, slot, seed: seed + slot * 77 }, theme));
            const building = assembleBuilding(columnsFor(slots), rooms, 3);
            const { grid, ...rest } = building;
            return { ...rest, grid: { w: grid.w, h: grid.h, version: grid.version, cells: Array.from(grid.cells) } };
          },
        });
      }
    }
  }
  return cases;
}

function roomCases(): Case[] {
  const cases: Case[] = [];
  for (const [themeIndex, theme] of THEMES.entries()) {
    for (let slot = 0; slot < 8; slot++) {
      for (const seed of SEEDS) {
        cases.push({
          label: `room slot=${slot} theme=${themeIndex} seed=${seed}`,
          dump: () => ({ variant: roomVariant(seed), area: layoutProjectRoom({ id: `/r/${slot}`, slot, seed }, theme) }),
        });
      }
    }
  }
  return cases;
}

function exteriorCases(): Case[] {
  const cases: Case[] = [];
  for (let cols = 3; cols <= 10; cols++) cases.push({ label: `exterior cols=${cols}`, dump: () => layoutExterior(cols) });
  for (let slot = 0; slot < 16; slot++) {
    for (const last of [false, true]) cases.push({ label: `shell slot=${slot} last=${last}`, dump: () => slotShell(slot, last) });
  }
  return cases;
}

describe('building layout: golden fingerprints', () => {
  afterAll(() => setCoreLayout('full'));
  const cases = [...buildingCases(), ...roomCases(), ...exteriorCases()];

  it('has not changed a single tile, rectangle, id or list order', () => {
    const current = cases.map((item) => fingerprint(stableJson(item.dump())));
    if (process.env.UPDATE_GOLDEN) {
      const file: GoldenFile = { count: cases.length, hashes: current.join('') };
      writeFileSync(GOLDEN_FILE, `${JSON.stringify(file)}\n`);
      return;
    }
    const golden = JSON.parse(readFileSync(GOLDEN_FILE, 'utf8')) as GoldenFile;
    expect(cases.length, 'the list of cases changed: regenerate the golden file (see the top of this test)').toBe(golden.count);
    const changed = cases.filter((_, i) => golden.hashes.slice(i * HASH_WIDTH, (i + 1) * HASH_WIDTH) !== current[i]);
    const shown = changed
      .slice(0, 15)
      .map((item) => `  ${item.label}`)
      .join('\n');
    expect(changed.length, `${changed.length} of ${cases.length} layouts changed, for example:\n${shown}`).toBe(0);
  });
});
