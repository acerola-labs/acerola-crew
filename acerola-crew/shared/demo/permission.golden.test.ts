/// <reference types="node" />
// Regression net for the fake permission requests and GitHub events of the demo: many seeded draws of every kind and
// channel are serialized and hashed, then compared with permission.golden.json. Re-record only ON PURPOSE:
//
//   UPDATE_GOLDEN=1 npx vitest run shared/demo/permission.golden.test.ts
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../hash.util';
import { demoGitHubEvent } from './github.util';
import { demoCodexPermission, demoPatchText, demoPermission, type DemoPermissionSource } from './permission.module';

const GOLDEN_FILE = join(dirname(fileURLToPath(import.meta.url)), 'permission.golden.json');
const NOW = 1_700_000_000_000;

const SOURCES: DemoPermissionSource[] = [
  {
    files: ['src/a.ts', 'src/b.tsx'],
    commands: ['npm test', 'git status', 'curl -s http://localhost:3000/health'],
    cwd: '/Users/dev/projetos/x',
  },
  { files: [], commands: [] },
  { files: ['only.md'], commands: ['npm run build'] },
];

function digest(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function claudeRequests(): unknown[] {
  const out: unknown[] = [];
  for (const [index, source] of SOURCES.entries()) {
    const rng = mulberry32(100 + index);
    for (let n = 0; n < 200; n++)
      out.push(demoPermission(`p${n}`, source, rng, NOW + n, [undefined, 'permission', 'question'][n % 3] as undefined));
  }
  return out;
}

function codexRequests(): unknown[] {
  const out: unknown[] = [];
  for (const [index, source] of SOURCES.entries()) {
    const rng = mulberry32(200 + index);
    for (let n = 0; n < 200; n++) out.push(demoCodexPermission(`c${n}`, source, rng, NOW + n, n % 2 ? 'parallel' : 'blocking'));
  }
  return out;
}

function githubEvents(): unknown[] {
  const rng = mulberry32(7);
  return Array.from({ length: 400 }, (_, n) =>
    demoGitHubEvent(rng, { branch: n % 3 ? 'feat/x' : undefined, alarm: n % 2 === 0, pr: 12 + (n % 9) }),
  );
}

describe('demo permissions golden', () => {
  it('matches the recorded draws', () => {
    const current = {
      claude: digest(claudeRequests()),
      codex: digest(codexRequests()),
      github: digest(githubEvents()),
      patch: digest([demoPatchText('a.ts', ['- old', '+ new', 'ctx']), demoPatchText('b.ts', ['x', '+ y'], true)]),
    };
    if (process.env.UPDATE_GOLDEN || !existsSync(GOLDEN_FILE)) {
      writeFileSync(GOLDEN_FILE, `${JSON.stringify(current, null, 2)}\n`);
      return;
    }
    expect(current).toEqual(JSON.parse(readFileSync(GOLDEN_FILE, 'utf8')));
  });
});
