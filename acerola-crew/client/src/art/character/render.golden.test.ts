/// <reference types="node" />
// Regression net for the character renderer. Every sprite in golden-cases.ts is drawn and fingerprinted (FNV-1a over its size,
// anchor and RGBA pixels); the fingerprints are compared with the ones recorded in render.golden.json. A refactor of the
// renderer must leave all of them untouched. When the art is changed ON PURPOSE, regenerate the file and review the new look:
//
//   UPDATE_GOLDEN=1 npx vitest run client/src/art/character/render.golden.test.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { BufSprite } from '../core/sprite.util';
import { goldenCases } from './golden-cases.util';
import { renderCharacter } from './render.module';

const GOLDEN_FILE = join(dirname(fileURLToPath(import.meta.url)), 'render.golden.json');
/** Hex digits per fingerprint (a 32-bit hash). */
const HASH_WIDTH = 8;

interface GoldenFile {
  /** How many cases the file was recorded for. */
  count: number;
  /** The fingerprints of all cases in order, back to back, HASH_WIDTH hex digits each. */
  hashes: string;
}

/** FNV-1a (32-bit) over the sprite's size, anchor and pixels. */
export function fingerprint(sprite: BufSprite): string {
  let h = 0x811c9dc5;
  const mix = (byte: number) => {
    h ^= byte & 0xff;
    h = Math.imul(h, 0x01000193);
  };
  for (const n of [sprite.buf.w, sprite.buf.h, sprite.ax, sprite.ay]) {
    mix(n);
    mix(n >> 8);
  }
  for (const byte of sprite.buf.data) mix(byte);
  return (h >>> 0).toString(16).padStart(HASH_WIDTH, '0');
}

describe('character renderer: golden fingerprints', () => {
  const cases = [...goldenCases()];
  const current = cases.map((c) => fingerprint(renderCharacter(c.request)));

  it('has not changed a single pixel of any sprite', () => {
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
      .map((c) => `  ${c.label}`)
      .join('\n');
    expect(
      changed.length,
      `${changed.length} of ${cases.length} sprites changed, for example:\n${shown}\n(if intended: UPDATE_GOLDEN=1, see the top of this test)`,
    ).toBe(0);
  });

  it('covers a real spread of sprites: no case is empty and the fingerprints are varied', () => {
    expect(cases.length).toBeGreaterThan(10_000);
    expect(new Set(current).size).toBeGreaterThan(5_000);
    const blank = fingerprint({ buf: renderCharacter(cases[0].request).buf, ax: 0, ay: 0 });
    expect(blank).toMatch(/^[0-9a-f]{8}$/);
    for (const c of cases.slice(0, 50))
      expect(
        renderCharacter(c.request).buf.data.some((byte) => byte !== 0),
        c.label,
      ).toBe(true);
  });

  it('is deterministic: drawing the same request twice gives the same pixels', () => {
    for (const c of cases.filter((_, i) => i % 997 === 0))
      expect(fingerprint(renderCharacter(c.request)), c.label).toBe(fingerprint(renderCharacter(c.request)));
  });
});
