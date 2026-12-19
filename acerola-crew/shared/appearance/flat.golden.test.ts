/// <reference types="node" />
// Regression net for appearance-flat.module.ts: 3000 seeds, with and without look, subagent lanyard and editor parts,
// go through appearanceFromSeed / flattenAppearance and the hash of the serialized outputs is compared with
// appearance-flat.golden.json. The order of the draws decides every appearance. Re-record only ON PURPOSE:
//
//   UPDATE_GOLDEN=1 npx vitest run shared/appearance-flat.golden.test.ts
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { hash32 } from '../hash.util';
import { appearanceFromSeed, flattenAppearance } from './flat.module';

const GOLDEN_FILE = join(dirname(fileURLToPath(import.meta.url)), 'appearance-flat.golden.json');

function seeds(): number[] {
  return Array.from({ length: 3000 }, (_, n) => hash32(`seed-${n}`));
}

describe('appearance-flat golden', () => {
  it('matches the recorded appearances', () => {
    const plain = createHash('sha256');
    const withLook = createHash('sha256');
    const withParts = createHash('sha256');
    const flat = createHash('sha256');
    for (const seed of seeds()) {
      plain.update(JSON.stringify(appearanceFromSeed(seed)));
      withLook.update(JSON.stringify([appearanceFromSeed(seed, { look: 'f' }), appearanceFromSeed(seed, { look: 'm', sub: true })]));
      withParts.update(
        JSON.stringify(appearanceFromSeed(seed, { parts: { hairStyle: 'afro', top: '#112233', shoes: undefined }, look: 'f' })),
      );
      flat.update(JSON.stringify([flattenAppearance(seed), flattenAppearance(seed, { accessory: 'bow' }, 'm')]));
    }
    const current = {
      plain: plain.digest('hex'),
      withLook: withLook.digest('hex'),
      withParts: withParts.digest('hex'),
      flat: flat.digest('hex'),
    };
    if (process.env.UPDATE_GOLDEN || !existsSync(GOLDEN_FILE)) {
      writeFileSync(GOLDEN_FILE, `${JSON.stringify(current, null, 2)}\n`);
      return;
    }
    expect(current).toEqual(JSON.parse(readFileSync(GOLDEN_FILE, 'utf8')));
  });
});
