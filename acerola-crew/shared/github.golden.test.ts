/// <reference types="node" />
// Regression net for github.module.ts: every event kind with and without its optional fields goes through bannerOf,
// githubEventKey, describeGitHubEvent and RoomEffects, and the serialized outputs are compared with github.golden.json.
// Re-record only ON PURPOSE:
//
//   UPDATE_GOLDEN=1 npx vitest run shared/github.golden.test.ts
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { bannerOf, describeGitHubEvent, githubEventKey, RoomEffects, type GitHubEvent, type GitHubEventKind } from './github.module';

const GOLDEN_FILE = join(dirname(fileURLToPath(import.meta.url)), 'github.golden.json');
const KINDS: GitHubEventKind[] = ['pr_opened', 'pr_merged', 'push', 'ci_failed', 'ci_passed', 'release'];
const VARIANTS: Array<Partial<GitHubEvent>> = [
  {},
  { number: 12 },
  { branch: 'feat/checkout' },
  { tag: 'v1.2.3' },
  { workflow: 'CI' },
  { workflow: 'build-test', url: 'https://github.com/a/b/actions/runs/1' },
  { number: 3, repo: 'a/b', branch: 'a-very-long-branch-name-that-needs-cutting-somewhere', workflow: 'Testes' },
  { tag: 'v10.20.30-release-candidate-with-a-long-name', url: 'u' },
];

function allEvents(): GitHubEvent[] {
  return KINDS.flatMap((kind) => VARIANTS.map((variant) => ({ kind, ...variant })));
}

function effectsTimeline(): unknown[] {
  const effects = new RoomEffects();
  const out: unknown[] = [];
  let now = 1_000;
  for (const event of allEvents()) {
    out.push(effects.apply('room', event, now, now % 2 ? 'agent' : undefined), effects.get('room', now));
    now += 7_000;
    out.push(effects.prune(now), effects.get('room', now));
    now += 120_000;
  }
  return out;
}

describe('github.module golden', () => {
  it('matches the recorded outputs', () => {
    const current = JSON.parse(
      JSON.stringify({
        banners: allEvents().map((event) => bannerOf(event)),
        keys: allEvents().map((event) => githubEventKey(event)),
        texts: allEvents().map((event) => describeGitHubEvent(event, 'Ana', 'loja')),
        effects: effectsTimeline(),
      }),
    );
    if (process.env.UPDATE_GOLDEN || !existsSync(GOLDEN_FILE)) {
      writeFileSync(GOLDEN_FILE, `${JSON.stringify(current, null, 1)}\n`);
      return;
    }
    expect(current).toEqual(JSON.parse(readFileSync(GOLDEN_FILE, 'utf8')));
  });
});
