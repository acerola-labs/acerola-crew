// GitHub events read from the transcripts — no token and no network (works in Docker, which only mounts the
// transcripts): PR opened or merged, push, CI (failed/passed) and release. They come from the tool calls
// (Bash with gh/git, GitHub MCP) and from their results:
// - Claude Code itself records in `toolUseResult.gitOperation` what a Bash call did on git/GitHub
//   ({pr: {number, url, action: 'created'|'merged'}, push: {branch}}): this is the preferred source;
// - without it (old versions, CI, release), the output of the commands (`gh pr create` prints the PR URL,
//   `git push` the lines "abc..def  main -> main", `gh run watch` the header "✓ main CI · 123"...);
// - background CI: the exit code of the completion notification, when it is the gh's own.
// Only success counts (no celebration for a command that failed); when in doubt, no event.
// Pure: the parser (transcript.ts) stores the calls and emits the 'github' signal.
import { basename, shellWords } from '../../shared/activity/activity.module';
import type { GitHubEvent } from '../../shared/github.module';
import { notificationOutcome } from './shells.module';

/** Git/gh operations that can turn into an event. */
type Op = 'push' | 'pr_create' | 'pr_merge' | 'pr_checks' | 'run_watch' | 'run_view' | 'release_create';

/** Call kept until its result arrives. */
export interface GitHubCall {
  /** Tool name (Bash or mcp__…). */
  tool: string;
  /** Operations: the ones of the command (Bash) or of the tool (MCP). */
  ops: Op[];
  /** PR from the arguments (gh pr merge 12, gh pr checks 12) or from the MCP call. */
  number?: number;
  /** "owner/repo" from -R/--repo or from the MCP call. */
  repo?: string;
  /** Branch from the MCP arguments (push_files). */
  branch?: string;
  /** git push --dry-run / --delete: does not send commits. */
  noPush?: boolean;
  /** gh pr merge --auto: only schedules the merge. */
  auto?: boolean;
  /** gh release create --draft: draft, does not publish. */
  draft?: boolean;
  /** gh run watch --exit-status: the exit code says whether the CI passed. */
  exitStatus?: boolean;
  /** The command's exit code is the one of gh CI (last command, no pipe after it). */
  ciExit?: boolean;
  /** Launched in the background: the outcome arrives in the completion notification. */
  background?: boolean;
}

// ---------------------------------------------------------------- command

/** A simple command of the script and the operator that comes after it ('' at the end). */
interface Segment {
  words: string[];
  next: string;
}

const HEREDOC = /(?<!<)<<-?\s*(['"]?)([A-Za-z_][\w-]*)\1/g;

/** Removes the body of heredocs (commit/PR text is not a command). */
function withoutHeredocs(command: string): string {
  const out: string[] = [];
  let ends: string[] = [];
  for (const line of command.split('\n')) {
    if (ends.length) {
      if (line.trim() === ends[0]) ends = ends.slice(1);
      continue;
    }
    out.push(line);
    for (const match of line.matchAll(HEREDOC)) ends.push(match[2]);
  }
  return out.join('\n');
}

/**
 * Splits a shell script into simple commands: splits on `;`, `&&`, `||`, `|`, `&`, line breaks and
 * grouping parentheses, outside quotes and of `$(...)`/backticks (which stay whole inside the word).
 */
export function scriptSegments(command: string): Segment[] {
  const src = withoutHeredocs(command.slice(0, 20_000));
  const segs: Segment[] = [];
  let start = 0;
  let quote: string | null = null;
  let depth = 0;
  const cut = (end: number, next: string) => {
    const text = src.slice(start, end).trim();
    if (text) segs.push({ words: shellWords(text), next });
    else if (segs.length && next) segs[segs.length - 1].next = next;
  };
  for (let i = 0; i < src.length; i++) {
    const char = src[i];
    if (quote) {
      if (char === '\\' && quote !== "'") i++;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === '\\') {
      i++;
      continue;
    }
    if (char === "'" || char === '"' || char === '`') {
      quote = char;
      continue;
    }
    if (char === '$' && src[i + 1] === '(') {
      depth++;
      i++;
      continue;
    }
    if (depth) {
      if (char === '(') depth++;
      else if (char === ')') depth--;
      continue;
    }
    let operator = '';
    if ((char === '&' && src[i + 1] === '&') || (char === '|' && src[i + 1] === '|')) operator = char + char;
    else if (char === '|' || char === ';' || char === '\n' || char === '(' || char === ')' || char === '{' || char === '}') operator = char;
    else if (char === '&' && src[i - 1] !== '>' && src[i - 1] !== '<' && src[i + 1] !== '>') operator = char;
    if (!operator) continue;
    cut(i, operator === '\n' || operator === '(' || operator === ')' || operator === '{' || operator === '}' ? ';' : operator);
    i += operator.length - 1;
    start = i + 1;
  }
  cut(src.length, '');
  if (segs.length) segs[segs.length - 1].next = '';
  return segs;
}

const ASSIGN = /^[A-Za-z_][A-Za-z0-9_]*=/;
const WRAPPERS = new Set([
  'sudo',
  'nohup',
  'time',
  'command',
  'builtin',
  'exec',
  'env',
  'caffeinate',
  'then',
  'do',
  'else',
  'elif',
  'if',
  'while',
  'until',
  '!',
]);

/** Removes assignments (`X=1`), keywords (`then`, `do`) and prefixes (`timeout 600`, `nohup`). */
function stripWrappers(words: string[]): string[] {
  let i = 0;
  for (let guard = 0; guard < 12 && i < words.length; guard++) {
    const word = words[i];
    if (ASSIGN.test(word) || WRAPPERS.has(word)) i++;
    else if (word === 'timeout' || word === 'gtimeout') {
      i++;
      while (i < words.length && words[i].startsWith('-')) i++;
      i++; // duration
    } else break;
  }
  return words.slice(i);
}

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

/** Reads a Bash call: which git/gh operations it does (empty = nothing of interest). */
export function bashCall(command: string): GitHubCall | undefined {
  if (!/\b(?:git|gh)\b/.test(command)) return undefined;
  const call: GitHubCall = { tool: 'Bash', ops: [] };
  const segs = scriptSegments(command);
  segs.forEach((seg, idx) => {
    const words = stripWrappers(seg.words);
    const prog = basename(words[0] ?? '');
    const last = idx === segs.length - 1;
    if (prog === 'git') {
      let i = 1;
      while (i < words.length && words[i].startsWith('-')) i += GIT_VALUED.has(words[i]) ? 2 : 1;
      if (words[i] !== 'push') return;
      const args = words.slice(i + 1);
      if (args.some((arg) => arg === '--dry-run' || arg === '-n' || arg === '--delete' || arg === '-d')) call.noPush = true;
      call.ops.push('push');
    } else if (prog === 'gh') {
      const args = words.slice(1);
      const pos: string[] = [];
      for (let i = 0; i < args.length && pos.length < 2; i++) {
        if (args[i].startsWith('-')) {
          if (GH_VALUED.has(args[i])) i++;
          continue;
        }
        pos.push(args[i]);
      }
      const [noun, verb] = pos;
      const rest = args.slice(args.indexOf(verb ?? '') + 1);
      const repo = flagValue(args, ['-R', '--repo']);
      if (repo && /^[\w.-]+\/[\w.-]+$/.test(repo)) call.repo = repo;
      const has = (...flags: string[]) => rest.some((arg) => flags.includes(arg));
      let operation: Op | undefined;
      if (noun === 'pr' && verb === 'create') operation = 'pr_create';
      else if (noun === 'pr' && verb === 'merge' && !has('--disable-auto')) {
        operation = 'pr_merge';
        if (has('--auto')) call.auto = true;
      } else if (noun === 'pr' && verb === 'checks') operation = 'pr_checks';
      else if (noun === 'run' && verb === 'watch') {
        operation = 'run_watch';
        if (has('--exit-status')) call.exitStatus = true;
      } else if (noun === 'run' && verb === 'view' && !has('--log', '--log-failed', '--web', '-w')) operation = 'run_view';
      else if (noun === 'release' && verb === 'create') {
        operation = 'release_create';
        if (has('--draft', '-d')) call.draft = true;
      }
      if (!operation) return;
      call.ops.push(operation);
      if (operation === 'pr_merge' || operation === 'pr_checks') call.number ??= prNumberIn(rest);
      // the script's exit code is this gh's: last command, with nothing chained after it
      if ((operation === 'pr_checks' || (operation === 'run_watch' && call.exitStatus)) && last && !seg.next) call.ciExit = true;
    }
  });
  return call.ops.length ? call : undefined;
}

/** GitHub MCP server (mcp__github__…, mcp__claude_ai_GitHub__…). */
function mcpGitHub(name: string): string | undefined {
  const match = /^mcp__([^_].*?)__(.+)$/.exec(name);
  return match && /github/i.test(match[1]) ? match[2] : undefined;
}

function num(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isInteger(value) && value > 0) return value;
  if (typeof value === 'string' && /^\d{1,7}$/.test(value)) return Number(value);
  return undefined;
}

/**
 * Keeps the call if it can produce a GitHub event: Bash with `git push`/`gh pr|run|release`
 * or a tool of a GitHub MCP server. Undefined = not of interest.
 */
export function githubCallOf(name: string, input: Record<string, unknown>): GitHubCall | undefined {
  if (name === 'Bash') return typeof input.command === 'string' ? bashCall(input.command) : undefined;
  const tool = mcpGitHub(name);
  if (!tool) return undefined;
  const call: GitHubCall = { tool: name, ops: [] };
  const owner = typeof input.owner === 'string' ? input.owner : undefined;
  const repo = typeof input.repo === 'string' ? input.repo : undefined;
  if (owner && repo) call.repo = `${owner}/${repo}`;
  call.number = num(input.pullNumber) ?? num(input.pull_number) ?? num(input.number);
  if (typeof input.branch === 'string') call.branch = input.branch;
  if (/(^|_)create_pull_request$/.test(tool)) call.ops.push('pr_create');
  else if (/(^|_)merge_pull_request$/.test(tool)) call.ops.push('pr_merge');
  else if (/(^|_)push_files$/.test(tool)) call.ops.push('push');
  else if (/workflow_run|check_run|status|actions_get|pull_request_read/.test(tool)) call.ops.push('run_view');
  return call.ops.length ? call : undefined;
}

// ---------------------------------------------------------------- result

function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((block) =>
        block && typeof block === 'object' && typeof (block as { text?: unknown }).text === 'string'
          ? (block as { text: string }).text
          : '',
      )
      .join('\n');
  }
  return '';
}

const PR_URL = /https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d{1,7})\b/g;
const RELEASE_URL = /https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/releases\/tag\/([^\s'"<>]+)/;
/**
 * After the "To <remote>" line (the one from `git fetch` is "From"): "   7917867..32a2814  main -> main",
 * " * [new branch]      x -> x" or " + a...b main -> main (forced update)".
 */
const PUSH_TO = /^To \S+/m;
const PUSH_OK = /^\s*[+* ]?\s*(?:[0-9a-f]{4,40}\.{2,3}[0-9a-f]{4,40}|\[new branch\])\s+\S+\s+->\s+(\S+)/m;
const PUSH_FAIL = /\[(?:remote )?rejected\]|failed to push|! \[/;
const PR_EXISTS = /\balready exists\b/i;
const MERGE_FAIL =
  /\b(?:not mergeable|merge conflicts?|failed to|could not|cannot be merged|permission denied|required status checks?|already merged|will be automatically merged|auto-merge)\b|GraphQL:|HTTP [45]\d\d|^\s*X\s/im;
/** Header of `gh run watch`/`gh run view`: "✓ main CI · 123" (X = failed, * = running). */
const RUN_HEADER = /^\s*([✓✔X✗*])\s+(\S+)\s+(.+?)\s+·\s+\d+\s*$/m;
const RUN_DONE = /\bRun (.+?) \(\d+\) completed with '(\w+)'/;
const FAILED_CONCLUSIONS = new Set(['failure', 'timed_out', 'startup_failure']);

type CiResult = { result: 'passed' | 'failed'; branch?: string; workflow?: string };
/** CI reading: result, 'pending' (still running: nothing to conclude) or undefined (says nothing). */
type CiRead = CiResult | 'pending' | undefined;
const PENDING = /^(pending|queued|in_progress|waiting|requested|expected)$/i;

function conclusion(value: unknown): 'passed' | 'failed' | undefined {
  if (typeof value !== 'string') return undefined;
  const normalized = value.trim().toLowerCase();
  if (normalized === 'success') return 'passed';
  return FAILED_CONCLUSIONS.has(normalized) ? 'failed' : undefined;
}

/** Workflow name without the "owner/repo#N" suffix of the header. */
function workflowName(raw: string): string | undefined {
  const name = raw.replace(/\s+[\w.-]+\/[\w.-]+#\d+$/, '').trim();
  return name ? name.slice(0, 40) : undefined;
}

/** PR checks (gh pr checks): failed if any failed; passed if all passed and nothing pending. */
function aggregateChecks(states: Array<{ name?: string; state: string }>): CiRead {
  if (!states.length) return undefined;
  const failed = states.find((entry) => /^(fail|failure|error|timed_out|startup_failure)$/i.test(entry.state));
  if (failed) return failed.name ? { result: 'failed', workflow: failed.name.slice(0, 40) } : { result: 'failed' };
  if (states.some((entry) => PENDING.test(entry.state))) return 'pending';
  return states.some((entry) => /^(pass|success)$/i.test(entry.state)) ? { result: 'passed' } : undefined;
}

/** JSON of `gh run view --json`, `gh pr checks --json` or of the CI MCP tools. */
function ciFromJson(json: unknown): CiRead {
  if (Array.isArray(json)) {
    const states = json
      .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
      .map((x) => ({ name: typeof x.name === 'string' ? x.name : undefined, state: String(x.bucket ?? x.conclusion ?? x.state ?? '') }))
      .filter((entry) => entry.state);
    return aggregateChecks(states);
  }
  if (!json || typeof json !== 'object') return undefined;
  const record = json as Record<string, unknown>;
  const branch =
    typeof record.head_branch === 'string' ? record.head_branch : typeof record.headBranch === 'string' ? record.headBranch : undefined;
  const workflow =
    typeof record.workflowName === 'string' ? record.workflowName : typeof record.name === 'string' ? record.name : undefined;
  const run = conclusion(record.conclusion);
  if (run && (record.status === undefined || record.status === 'completed')) {
    const ciResult: CiResult = { result: run };
    if (branch) ciResult.branch = branch;
    if (workflow) ciResult.workflow = workflow.slice(0, 40);
    return ciResult;
  }
  if (typeof record.status === 'string' && PENDING.test(record.status)) return 'pending';
  // combined status of a commit/PR: {state, statuses: [...]}
  if (typeof record.state === 'string' && Array.isArray(record.statuses)) {
    if (record.state === 'success') return { result: 'passed' };
    if (record.state === 'failure' || record.state === 'error') return { result: 'failed' };
    return record.state === 'pending' ? 'pending' : undefined;
  }
  if (Array.isArray(record.check_runs)) {
    return ciFromJson(
      (record.check_runs as Array<Record<string, unknown>>).map((check) => ({
        name: check?.name,
        state: check?.status === 'completed' ? check?.conclusion : check?.status,
      })),
    );
  }
  return undefined;
}

function parseJson(text: string): unknown {
  const trimmed = text.trim();
  if (!trimmed || (trimmed[0] !== '{' && trimmed[0] !== '[') || trimmed.length > 200_000) return undefined;
  try {
    return JSON.parse(trimmed);
  } catch {
    return undefined;
  }
}

/** CI result from the output of gh run watch/view, gh pr checks or of an MCP tool. */
function ciFromText(text: string, ops: readonly Op[]): CiRead {
  const run = ops.includes('run_watch') || ops.includes('run_view');
  if (run) {
    const header = RUN_HEADER.exec(text);
    if (header?.[1] === '*') return 'pending';
    if (header) {
      const ciResult: CiResult = { result: header[1] === '✓' || header[1] === '✔' ? 'passed' : 'failed', branch: header[2] };
      const workflow = workflowName(header[3]);
      if (workflow) ciResult.workflow = workflow;
      return ciResult;
    }
    const done = RUN_DONE.exec(text);
    const concluded = done ? conclusion(done[2]) : undefined;
    if (done && concluded) return { result: concluded, workflow: done[1].slice(0, 40) };
  }
  // whole JSON (MCP, --json) or a single JSON line (gh ... --json with --jq of an object)
  const whole = parseJson(text);
  const fromWhole = whole === undefined ? undefined : ciFromJson(whole);
  if (fromWhole) return fromWhole;
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  if (run) {
    for (const line of lines.slice(0, 20)) {
      const json = parseJson(line);
      if (json && !Array.isArray(json)) {
        const ciResult = ciFromJson(json);
        if (ciResult) return ciResult;
      }
    }
    // gh run view --json conclusion --jq .conclusion → "success"
    const concluded = lines.length ? conclusion(lines[0]) : undefined;
    if (concluded && ops.includes('run_view')) return { result: concluded };
  }
  if (ops.includes('pr_checks')) {
    if (/\bAll checks were successful\b/.test(text)) return { result: 'passed' };
    if (/\bSome checks were not successful\b/.test(text) || /\b[1-9]\d* failing\b/.test(text)) return { result: 'failed' };
    if (/\bSome checks are still pending\b/.test(text)) return 'pending';
    // no-TTY output: "name<TAB>pass|fail|pending|skipping<TAB>duration<TAB>url"
    const states = lines
      .map((line) => /^(.+?)\t(pass|fail|pending|skipping|cancel)\t/.exec(line))
      .filter((match): match is RegExpExecArray => !!match)
      .map((match) => ({ name: match[1], state: match[2] }));
    return aggregateChecks(states);
  }
  return undefined;
}

/** Exit code of the foreground command ("Exit code 1" at the start of the error result). */
function exitCodeOf(text: string): number | undefined {
  const match = /^Exit code (\d+)/.exec(text.trimStart());
  return match ? Number(match[1]) : undefined;
}

/** CI from the exit code of gh itself (gh run watch --exit-status, gh pr checks). */
function ciFromExit(call: GitHubCall, code: number): CiResult | undefined {
  if (!call.ciExit || code >= 128) return undefined; // killed by a signal: nothing is known
  if (call.ops.includes('run_watch')) return { result: code === 0 ? 'passed' : 'failed' };
  // gh pr checks: 1 = some failed, 8 = pending
  if (code === 8) return undefined;
  return { result: code === 0 ? 'passed' : 'failed' };
}

/** CI event: the branch from the output, else the PR of the checks, else the branch of the transcript. */
function ciEvent(call: GitHubCall, ciResult: CiResult, fallbackBranch?: string): GitHubEvent {
  const event: GitHubEvent = { kind: ciResult.result === 'passed' ? 'ci_passed' : 'ci_failed' };
  if (ciResult.workflow) event.workflow = ciResult.workflow;
  if (ciResult.branch) event.branch = ciResult.branch;
  else if (call.number !== undefined && (call.ops.includes('pr_checks') || call.tool !== 'Bash')) event.number = call.number;
  else if (fallbackBranch) event.branch = fallbackBranch;
  if (call.repo) event.repo = call.repo;
  return event;
}

function gitOperationEvent(call: GitHubCall, tur: Record<string, unknown>): GitHubEvent | undefined {
  const gitOperation = tur.gitOperation;
  if (!gitOperation || typeof gitOperation !== 'object') return undefined;
  const operation = gitOperation as Record<string, unknown>;
  const pullRequest = operation.pr && typeof operation.pr === 'object' ? (operation.pr as Record<string, unknown>) : undefined;
  if (pullRequest && (pullRequest.action === 'created' || pullRequest.action === 'merged')) {
    const event: GitHubEvent = { kind: pullRequest.action === 'created' ? 'pr_opened' : 'pr_merged' };
    const prNumber = num(pullRequest.number) ?? call.number;
    if (prNumber !== undefined) event.number = prNumber;
    const url = typeof pullRequest.url === 'string' ? pullRequest.url : undefined;
    const match = url ? /github\.com\/([\w.-]+\/[\w.-]+)\/pull\//.exec(url) : null;
    if (url && match) {
      event.url = url;
      event.repo = match[1];
    } else if (call.repo) event.repo = call.repo;
    return event;
  }
  const push = operation.push && typeof operation.push === 'object' ? (operation.push as Record<string, unknown>) : undefined;
  if (push && !call.noPush) {
    const event: GitHubEvent = { kind: 'push' };
    if (typeof push.branch === 'string' && push.branch) event.branch = push.branch.replace(/^(?:refs\/heads\/|origin\/)/, '');
    return event;
  }
  return undefined;
}

/**
 * GitHub event in the result of a stored call (undefined = nothing happened, it failed or it cannot be
 * sure). `branch` = the transcript's branch, for CI without a branch in the output.
 */
export function detectGitHubResult(
  call: GitHubCall,
  result: { content: unknown; tur: Record<string, unknown>; isError: boolean; branch?: string },
): GitHubEvent | undefined {
  let text = textOf(result.content);
  if (!text && typeof result.tur.stdout === 'string')
    text = `${result.tur.stdout}\n${typeof result.tur.stderr === 'string' ? result.tur.stderr : ''}`;
  text = text.slice(0, 200_000);
  const ops = call.ops;
  if (call.tool !== 'Bash') return mcpEvent(call, text, result.isError, result.branch);

  if (!result.isError) {
    const fromOp = gitOperationEvent(call, result.tur);
    if (fromOp) return fromOp;
  }
  if (ops.includes('pr_merge') && !call.auto && !result.isError && !MERGE_FAIL.test(text)) {
    const event: GitHubEvent = { kind: 'pr_merged' };
    const prNumber = call.number ?? num(/\bpull request (?:[\w.-]+\/[\w.-]+)?#(\d+)/i.exec(text)?.[1]);
    if (prNumber !== undefined) event.number = prNumber;
    if (call.repo) event.repo = call.repo;
    return event;
  }
  if (ops.includes('pr_create') && !result.isError && !PR_EXISTS.test(text)) {
    const urls = [...text.matchAll(PR_URL)];
    const match = urls.at(-1);
    if (match) return { kind: 'pr_opened', number: Number(match[2]), repo: match[1], url: match[0] };
  }
  if (ops.includes('release_create') && !call.draft && !result.isError) {
    const match = RELEASE_URL.exec(text);
    if (match && !match[2].startsWith('untagged-'))
      return { kind: 'release', tag: safeDecode(match[2]).slice(0, 60), repo: match[1], url: match[0] };
  }
  if (ops.some((operation) => operation === 'run_watch' || operation === 'run_view' || operation === 'pr_checks')) {
    // error without "Exit code N" (blocked, refused, interrupted): gh never ran
    const read = ciFromText(text, ops);
    const code = result.isError ? exitCodeOf(text) : 0;
    const ciResult = read === 'pending' ? undefined : (read ?? (code !== undefined ? ciFromExit(call, code) : undefined));
    if (ciResult) return ciEvent(call, ciResult, result.branch);
  }
  if (ops.includes('push') && !call.noPush && !PUSH_FAIL.test(text)) {
    const pushTo = PUSH_TO.exec(text);
    const match = pushTo ? PUSH_OK.exec(text.slice(pushTo.index)) : null;
    if (match) return { kind: 'push', branch: match[1].replace(/^refs\/heads\//, '') };
  }
  return undefined;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** Result of a GitHub MCP tool (JSON as text). */
function mcpEvent(call: GitHubCall, text: string, isError: boolean, branch?: string): GitHubEvent | undefined {
  if (isError) return undefined;
  const operation = call.ops[0];
  const json = parseJson(text);
  const record = json && typeof json === 'object' && !Array.isArray(json) ? (json as Record<string, unknown>) : undefined;
  if (operation === 'pr_create') {
    const match = [...text.matchAll(PR_URL)][0];
    const prNumber = (match ? Number(match[2]) : undefined) ?? num(record?.number);
    if (prNumber === undefined) return undefined;
    const event: GitHubEvent = { kind: 'pr_opened', number: prNumber };
    const repo = match?.[1] ?? call.repo;
    if (repo) event.repo = repo;
    if (match) event.url = match[0];
    return event;
  }
  if (operation === 'pr_merge') {
    // JSON {"merged": true, ...}; in text, "merged" without a failure sign
    const merged = record ? record.merged === true : /\bmerged\b/i.test(text) && !MERGE_FAIL.test(text);
    if (!merged) return undefined;
    const event: GitHubEvent = { kind: 'pr_merged' };
    if (call.number !== undefined) event.number = call.number;
    if (call.repo) event.repo = call.repo;
    return event;
  }
  if (operation === 'push') {
    const event: GitHubEvent = { kind: 'push' };
    if (call.branch) event.branch = call.branch;
    return event;
  }
  if (operation === 'run_view' && json !== undefined) {
    const ciResult = ciFromJson(json);
    if (ciResult && ciResult !== 'pending') return ciEvent(call, ciResult, branch);
  }
  return undefined;
}

/**
 * CI launched in the background (gh run watch --exit-status, gh pr checks): the outcome is the exit code
 * of the completion notification — only when it is the gh's own (`ciExit`).
 */
export function detectGitHubNotification(
  call: GitHubCall,
  status: string | undefined,
  summary: string | undefined,
  branch?: string,
): GitHubEvent | undefined {
  if (!call.ciExit) return undefined;
  const outcome = notificationOutcome('shell', status, summary);
  if (outcome !== 'ok' && outcome !== 'failed') return undefined;
  const exit = summary ? /exit code (-?\d+)/i.exec(summary)?.[1] : undefined;
  const code = exit !== undefined ? Number(exit) : outcome === 'ok' ? 0 : 1;
  const ciResult = ciFromExit(call, code);
  return ciResult ? ciEvent(call, ciResult, branch) : undefined;
}
