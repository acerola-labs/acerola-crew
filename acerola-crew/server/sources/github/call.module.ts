// Reading of the calls that can turn into a GitHub event: a Bash command with `git push` or `gh pr|run|release`, or a tool of a
// GitHub MCP server.
import { basename } from '../../../shared/activity/activity.module';
import type { GitHubCall, Op } from './call.type';
import { num } from './fields.util';
import { scriptSegments, stripWrappers } from './script.util';

/** First PR number in the arguments: "12", "#12" or the PR URL. */
function prNumberIn(args: string[]): number | undefined {
  for (const arg of args) {
    const match = /^#?(\d{1,7})$/.exec(arg) ?? /\/pull\/(\d{1,7})\b/.exec(arg);
    if (match) return Number(match[1]);
  }
  return undefined;
}

/** Value of a flag (`-R x`, `--repo x`, `--repo=x`). */
function flagValue(args: string[], names: string[]): string | undefined {
  for (let i = 0; i < args.length; i++) {
    for (const name of names) {
      if (args[i] === name && i + 1 < args.length) return args[i + 1];
      if (name.startsWith('--') && args[i].startsWith(`${name}=`)) return args[i].slice(name.length + 1);
    }
  }
  return undefined;
}

const GIT_VALUED = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--exec-path']);
const GH_VALUED = new Set(['-R', '--repo', '--hostname']);
const NO_PUSH_FLAGS = new Set(['--dry-run', '-n', '--delete', '-d']);

/** The `gh` operation of each "noun verb" pair. */
const GH_OPERATIONS: Record<string, Op> = {
  'pr create': 'pr_create',
  'pr merge': 'pr_merge',
  'pr checks': 'pr_checks',
  'run watch': 'run_watch',
  'run view': 'run_view',
  'release create': 'release_create',
};
/** Flags that take the operation out (it does not do what the event says). */
const EXCLUDING_FLAGS: Partial<Record<Op, string[]>> = {
  pr_merge: ['--disable-auto'],
  run_view: ['--log', '--log-failed', '--web', '-w'],
};
/** The flags that mark the call, and the field of the call each one sets. */
const FLAG_EFFECTS: Partial<Record<Op, { flags: string[]; field: 'auto' | 'exitStatus' | 'draft' }>> = {
  pr_merge: { flags: ['--auto'], field: 'auto' },
  run_watch: { flags: ['--exit-status'], field: 'exitStatus' },
  release_create: { flags: ['--draft', '-d'], field: 'draft' },
};

/** Registers a `git push` of the command (words after the program); other git commands are ignored. */
function addGitPush(call: GitHubCall, words: string[]): void {
  let i = 1;
  while (i < words.length && words[i].startsWith('-')) i += GIT_VALUED.has(words[i]) ? 2 : 1;
  if (words[i] !== 'push') return;
  const args = words.slice(i + 1);
  if (args.some((arg) => NO_PUSH_FLAGS.has(arg))) call.noPush = true;
  call.ops.push('push');
}

/** The first two arguments that are not flags (the noun and the verb of `gh pr create`), skipping the values of flags. */
function leadingPositionals(args: string[]): string[] {
  const positionals: string[] = [];
  for (let i = 0; i < args.length && positionals.length < 2; i++) {
    if (args[i].startsWith('-')) {
      if (GH_VALUED.has(args[i])) i++;
      continue;
    }
    positionals.push(args[i]);
  }
  return positionals;
}

/** The operation of a gh command, or undefined when the command is not one that turns into an event. */
function ghOperation(noun: string | undefined, verb: string | undefined, rest: string[]): Op | undefined {
  const operation = GH_OPERATIONS[`${noun} ${verb}`];
  if (!operation) return undefined;
  const excluding = EXCLUDING_FLAGS[operation];
  return excluding && rest.some((arg) => excluding.includes(arg)) ? undefined : operation;
}

/** Whether the script's exit code is this gh's: a CI check, or a run watch that exits with the run's status. */
function exitsWithCi(call: GitHubCall, operation: Op): boolean {
  return operation === 'pr_checks' || (operation === 'run_watch' && !!call.exitStatus);
}

/** Keeps the repo of `-R owner/name` when it has that shape. */
function noteGhRepo(call: GitHubCall, args: string[]): void {
  const repo = flagValue(args, ['-R', '--repo']);
  if (repo && /^[\w.-]+\/[\w.-]+$/.test(repo)) call.repo = repo;
}

/** Marks the field a flag of the operation turns on (for example `--auto` on a merge). */
function noteFlagEffect(call: GitHubCall, operation: Op, rest: string[]): void {
  const effect = FLAG_EFFECTS[operation];
  if (effect && rest.some((arg) => effect.flags.includes(arg))) call[effect.field] = true;
}

/** Registers the gh operation of the command (words after the program); `isFinal`: the last command with nothing chained after it. */
function addGhOperation(call: GitHubCall, words: string[], isFinal: boolean): void {
  const args = words.slice(1);
  const [noun, verb] = leadingPositionals(args);
  const rest = args.slice(args.indexOf(verb ?? '') + 1);
  noteGhRepo(call, args);
  const operation = ghOperation(noun, verb, rest);
  if (!operation) return;
  noteFlagEffect(call, operation, rest);
  call.ops.push(operation);
  if (operation === 'pr_merge' || operation === 'pr_checks') call.number ??= prNumberIn(rest);
  // the script's exit code is this gh's: last command, with nothing chained after it
  if (exitsWithCi(call, operation) && isFinal) call.ciExit = true;
}

/** Reads a Bash call: which git/gh operations it does (empty = nothing of interest). */
export function bashCall(command: string): GitHubCall | undefined {
  if (!/\b(?:git|gh)\b/.test(command)) return undefined;
  const call: GitHubCall = { tool: 'Bash', ops: [] };
  const segs = scriptSegments(command);
  segs.forEach((seg, idx) => {
    const words = stripWrappers(seg.words);
    const prog = basename(words[0] ?? '');
    if (prog === 'git') addGitPush(call, words);
    else if (prog === 'gh') addGhOperation(call, words, idx === segs.length - 1 && !seg.next);
  });
  return call.ops.length ? call : undefined;
}

/** GitHub MCP server (mcp__github__…, mcp__claude_ai_GitHub__…). */
function mcpGitHub(name: string): string | undefined {
  const match = /^mcp__([^_].*?)__(.+)$/.exec(name);
  return match && /github/i.test(match[1]) ? match[2] : undefined;
}

/** The operation of each GitHub MCP tool, in the order they are tried. */
const MCP_OPERATIONS: Array<[RegExp, Op]> = [
  [/(^|_)create_pull_request$/, 'pr_create'],
  [/(^|_)merge_pull_request$/, 'pr_merge'],
  [/(^|_)push_files$/, 'push'],
  [/workflow_run|check_run|status|actions_get|pull_request_read/, 'run_view'],
];

/** The call of a GitHub MCP tool, with the repo, PR and branch of its arguments. */
function mcpCall(name: string, tool: string, input: Record<string, unknown>): GitHubCall | undefined {
  const call: GitHubCall = { tool: name, ops: [] };
  const owner = typeof input.owner === 'string' ? input.owner : undefined;
  const repo = typeof input.repo === 'string' ? input.repo : undefined;
  if (owner && repo) call.repo = `${owner}/${repo}`;
  call.number = num(input.pullNumber) ?? num(input.pull_number) ?? num(input.number);
  if (typeof input.branch === 'string') call.branch = input.branch;
  const operation = MCP_OPERATIONS.find(([pattern]) => pattern.test(tool));
  if (operation) call.ops.push(operation[1]);
  return call.ops.length ? call : undefined;
}

/**
 * Keeps the call if it can produce a GitHub event: Bash with `git push`/`gh pr|run|release`
 * or a tool of a GitHub MCP server. Undefined = not of interest.
 */
export function githubCallOf(name: string, input: Record<string, unknown>): GitHubCall | undefined {
  if (name === 'Bash') return typeof input.command === 'string' ? bashCall(input.command) : undefined;
  const tool = mcpGitHub(name);
  return tool ? mcpCall(name, tool, input) : undefined;
}
