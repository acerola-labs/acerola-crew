// Fake GitHub events of the demo mode: from time to time someone opens or merges a PR, publishes a release or sees the CI
// fail (and then pass), so the party and the alarm of the rooms show up in screenshots without any real data.
import type { GitHubEvent } from '../github.module';
import { tr } from '../i18n.module';

const WORKFLOWS = ['CI', 'build-test', tr('Testes'), tr('Lint e tipos'), 'Deploy'];
/** Chance that the next event of an alarmed room is the fix (a green CI). */
const FIX_CHANCE = 0.75;
/** Upper bounds (exclusive) of the roll for each kind of event, in the order they are checked. */
const PR_OPENED_BELOW = 0.32;
const PR_MERGED_BELOW = 0.58;
const CI_FAILED_BELOW = 0.84;
const CI_PASSED_BELOW = 0.92;
const MERGED_PR_LOOKBACK = 3;
const RELEASE_MAJOR_MAX = 3;
const VERSION_DIGIT_RANGE = 10;

/** What shapes the next fake event: the branch, whether the room is already alarmed and the next PR number. */
export interface DemoGitHubEventOptions {
  branch?: string;
  /** The room already has a red CI. */
  alarm: boolean;
  /** Number of the next fake PR. */
  pr: number;
}

/** A fake release event with a random semantic version tag. */
function releaseEvent(rng: () => number): GitHubEvent {
  const major = 1 + Math.floor(rng() * RELEASE_MAJOR_MAX);
  const minor = Math.floor(rng() * VERSION_DIGIT_RANGE);
  const patch = Math.floor(rng() * VERSION_DIGIT_RANGE);
  return { kind: 'release', tag: `v${major}.${minor}.${patch}` };
}

/**
 * Draws an event. `alarm` = the room already has a red CI: most of the time, the next event is the fix (a green CI).
 * `pr` = number of the next fake PR.
 */
export function demoGitHubEvent(rng: () => number, opts: DemoGitHubEventOptions): GitHubEvent {
  const branch = opts.branch ?? 'main';
  const workflow = WORKFLOWS[Math.floor(rng() * WORKFLOWS.length)];
  if (opts.alarm && rng() < FIX_CHANCE) return { kind: 'ci_passed', branch, workflow };
  const roll = rng();
  if (roll < PR_OPENED_BELOW) return { kind: 'pr_opened', number: opts.pr };
  if (roll < PR_MERGED_BELOW) return { kind: 'pr_merged', number: Math.max(1, opts.pr - 1 - Math.floor(rng() * MERGED_PR_LOOKBACK)) };
  if (roll < CI_FAILED_BELOW) return { kind: 'ci_failed', branch, workflow };
  if (roll < CI_PASSED_BELOW) return { kind: 'ci_passed', branch, workflow };
  return releaseEvent(rng);
}
