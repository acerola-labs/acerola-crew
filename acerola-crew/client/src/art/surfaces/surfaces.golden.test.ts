/// <reference types="node" />
// Regression net for the surfaces (floors, rugs, walls). Every surface below is drawn and fingerprinted (FNV-1a over size and RGBA
// pixels); the fingerprints are compared with the ones recorded in surfaces.golden.json. A refactor must leave all of them
// untouched. When the art is changed ON PURPOSE, regenerate the file and review the new look:
//
//   UPDATE_GOLDEN=1 npx vitest run client/src/art/surfaces/surfaces.golden.test.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { FloorKind, WallPattern, WallStyle } from '../api.type';
import type { PixelBuf } from '../core/pixbuf/pixbuf.module';
import { floorChunk } from './floor/floor.module';
import { renderRug } from './rug.util';
import { capColor, southWallTile, wallFaceTile } from './walls.module';

const GOLDEN_FILE = join(dirname(fileURLToPath(import.meta.url)), 'surfaces.golden.json');
const HASH_WIDTH = 8;

const FLOOR_KINDS: readonly FloorKind[] = [
  'carpet',
  'wood',
  'tile_check',
  'tile_white',
  'concrete',
  'marble',
  'grass',
  'sidewalk',
  'street',
];
const WALL_PATTERNS: readonly (WallPattern | undefined)[] = [
  undefined,
  'plain',
  'stripes',
  'tiles',
  'wood_panel',
  'brick',
  'glass',
  'marble',
];
const TINTS: readonly (string | undefined)[] = [undefined, '#c9d1dc', '#9bc3e8', '#f3f6fa'];
const CHUNKS: readonly (readonly [number, number])[] = [
  [0, 0],
  [1, 0],
  [0, 1],
  [-1, -2],
  [3, 5],
];
const RUG_SIZES: readonly (readonly [number, number])[] = [
  [32, 32],
  [48, 32],
  [64, 48],
  [96, 64],
];
const WALL_POSITIONS: readonly (readonly [number, number])[] = [
  [0, 0],
  [1, 1],
  [5, 2],
  [9, 3],
  [2, 7],
  [11, 12],
];

/** FNV-1a (32-bit) over the buffer size and pixels. */
function fingerprint(buf: PixelBuf): string {
  let h = 0x811c9dc5;
  const mix = (byte: number) => {
    h ^= byte & 0xff;
    h = Math.imul(h, 0x01000193);
  };
  for (const n of [buf.w, buf.h]) {
    mix(n);
    mix(n >> 8);
  }
  for (const byte of buf.data) mix(byte);
  return (h >>> 0).toString(16).padStart(HASH_WIDTH, '0');
}

function stringHash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(HASH_WIDTH, '0');
}

type Case = [label: string, hash: () => string];

function floorCases(): Case[] {
  const cases: Case[] = [];
  for (const kind of FLOOR_KINDS) {
    for (const seed of [0, 1, 7, 12345]) {
      for (const tint of TINTS) {
        for (const [cx, cy] of CHUNKS) {
          const label = `floor ${kind} seed=${seed} tint=${tint} chunk=${cx},${cy}`;
          cases.push([label, () => fingerprint(floorChunk(kind, cx, cy, { seed, tint, tint2: tint ? '#aab4c4' : undefined }))]);
        }
      }
    }
  }
  return cases;
}

function rugCases(): Case[] {
  const cases: Case[] = [];
  for (const [w, h] of RUG_SIZES) {
    for (const color of ['#b04a4a', '#4a6fb0', 'rgba(120,200,90,0.9)']) {
      for (const seed of [0, 1, 2, 3, 4, 5, -1, -2, 17])
        cases.push([`rug ${w}x${h} ${color} seed=${seed}`, () => fingerprint(renderRug(w, h, color, seed))]);
    }
  }
  return cases;
}

function wallCases(): Case[] {
  const cases: Case[] = [];
  for (const pattern of WALL_PATTERNS) {
    for (const exterior of [false, true]) {
      for (const trim of [undefined, '#7a5c3c']) {
        const style: WallStyle = { base: '#cfd6df', pattern, exterior, trim };
        const tag = `${pattern} exterior=${exterior} trim=${trim}`;
        cases.push([`capColor ${tag}`, () => stringHash(capColor(style))]);
        for (const [variant, col] of WALL_POSITIONS)
          cases.push([`wallFace ${tag} v=${variant} col=${col}`, () => fingerprint(wallFaceTile(style, variant, col))]);
        for (const col of [0, 1, 2, 3, 7]) cases.push([`southWall ${tag} col=${col}`, () => fingerprint(southWallTile(style, col))]);
      }
    }
  }
  return cases;
}

describe('surfaces: golden fingerprints', () => {
  const cases = [...floorCases(), ...rugCases(), ...wallCases()];
  const current = cases.map(([, hash]) => hash());

  it('has not changed a single pixel of any floor, rug or wall', () => {
    if (process.env.UPDATE_GOLDEN) {
      writeFileSync(GOLDEN_FILE, `${JSON.stringify({ count: cases.length, hashes: current.join('') })}\n`);
      return;
    }
    const golden = JSON.parse(readFileSync(GOLDEN_FILE, 'utf8')) as { count: number; hashes: string };
    expect(cases.length, 'the list of cases changed: regenerate the golden file (see the top of this test)').toBe(golden.count);
    const changed = cases.filter((_, i) => golden.hashes.slice(i * HASH_WIDTH, (i + 1) * HASH_WIDTH) !== current[i]);
    const shown = changed
      .slice(0, 15)
      .map(([label]) => `  ${label}`)
      .join('\n');
    expect(changed.length, `${changed.length} of ${cases.length} surfaces changed, for example:\n${shown}`).toBe(0);
  });

  it('covers a real spread of surfaces', () => {
    expect(cases.length).toBeGreaterThan(900);
    expect(new Set(current).size).toBeGreaterThan(300);
  });
});
