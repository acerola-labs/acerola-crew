// Golden files for the regression nets of the UI components: the recorded text sits next to the test, and
// `UPDATE_GOLDEN=1` rewrites it (only when a behavior change is intended).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from 'vitest';

/** Compares `actual` with the golden file `<name>.golden.txt` beside the test (or records it with UPDATE_GOLDEN=1). */
export function expectGolden(testUrl: string, name: string, actual: string): void {
  const file = join(dirname(fileURLToPath(testUrl)), `${name}.golden.txt`);
  if (process.env.UPDATE_GOLDEN || !existsSync(file)) {
    writeFileSync(file, actual);
    return;
  }
  expect(actual).toBe(readFileSync(file, 'utf8'));
}
