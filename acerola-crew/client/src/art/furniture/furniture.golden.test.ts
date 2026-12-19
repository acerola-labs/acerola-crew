/// <reference types="node" />
// Regression net for the furniture renderer. Every furniture kind is drawn in every variant, state and detail seed, and
// each result (base and front sprites, with anchors and dynamic regions) is fingerprinted with FNV-1a; the fingerprints are
// compared with the ones recorded in furniture.golden.json. A refactor must leave all of them untouched. When the art is
// changed ON PURPOSE, regenerate the file and review the new look:
//
//   UPDATE_GOLDEN=1 npx vitest run client/src/art/furniture/furniture.golden.test.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { FURNITURE, type FurnitureKind } from '../api.type';
import type { BufFurniture, BufSprite } from '../core/sprite.util';
import { SEED_VARIATIONS, renderFurniture } from './render-furniture.module';

const GOLDEN_FILE = join(dirname(fileURLToPath(import.meta.url)), 'furniture.golden.json');
/** Hex digits per fingerprint (a 32-bit hash). */
const HASH_WIDTH = 8;

interface GoldenFile {
  /** How many cases the file was recorded for. */
  count: number;
  /** The fingerprints of all cases in order, back to back, HASH_WIDTH hex digits each. */
  hashes: string;
}

interface FurnitureCase {
  label: string;
  kind: FurnitureKind;
  variant: string | undefined;
  state: number;
  seed: number;
}

/** Feeds numbers and text into a running FNV-1a hash. */
class Fnv {
  private hash = 0x811c9dc5;

  byte(value: number): void {
    this.hash ^= value & 0xff;
    this.hash = Math.imul(this.hash, 0x01000193);
  }

  int(value: number): void {
    this.byte(value);
    this.byte(value >> 8);
  }

  text(value: string): void {
    for (let i = 0; i < value.length; i++) this.int(value.charCodeAt(i));
  }

  hex(): string {
    return (this.hash >>> 0).toString(16).padStart(HASH_WIDTH, '0');
  }
}

function feedSprite(fnv: Fnv, sprite: BufSprite | undefined): void {
  if (!sprite) return fnv.int(-1);
  for (const n of [sprite.buf.w, sprite.buf.h, sprite.ax, sprite.ay]) fnv.int(n);
  fnv.text(JSON.stringify(sprite.rects ?? null));
  for (const byte of sprite.buf.data) fnv.byte(byte);
}

function fingerprint(furniture: BufFurniture): string {
  const fnv = new Fnv();
  feedSprite(fnv, furniture.base);
  feedSprite(fnv, furniture.front);
  return fnv.hex();
}

function range(count: number): number[] {
  return Array.from({ length: count }, (_, i) => i);
}

function furnitureCases(): FurnitureCase[] {
  const cases: FurnitureCase[] = [];
  for (const kind of Object.keys(FURNITURE) as FurnitureKind[]) {
    const def = FURNITURE[kind];
    for (const variant of def.variants ?? [undefined]) {
      for (const state of range(def.states ?? 1)) {
        for (const seed of range(SEED_VARIATIONS[kind] ?? 1)) {
          cases.push({ label: `${kind}/${variant ?? '-'}/state ${state}/seed ${seed}`, kind, variant, state, seed });
        }
      }
    }
  }
  return cases;
}

describe('furniture renderer: golden fingerprints', () => {
  const cases = furnitureCases();
  const current = cases.map((c) => fingerprint(renderFurniture(c.kind, c.variant, c.state, c.seed)));

  it('has not changed a single pixel of any furniture sprite', () => {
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

  it('covers every furniture kind and draws something for each case', () => {
    expect(new Set(cases.map((c) => c.kind)).size).toBe(Object.keys(FURNITURE).length);
    for (const c of cases)
      expect(
        renderFurniture(c.kind, c.variant, c.state, c.seed).base.buf.data.some((byte) => byte !== 0),
        c.label,
      ).toBe(true);
  });

  it('is deterministic: drawing the same case twice gives the same pixels', () => {
    for (const c of cases.filter((_, i) => i % 7 === 0)) {
      expect(fingerprint(renderFurniture(c.kind, c.variant, c.state, c.seed)), c.label).toBe(current[cases.indexOf(c)]);
    }
  });
});
