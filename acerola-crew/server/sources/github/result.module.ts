// GitHub events from the result of a stored call (and from the notification of a background one): what the command printed, what
// Claude Code recorded in `toolUseResult.gitOperation`, or what the GitHub MCP tool answered. Only success counts; when in
// doubt, no event.
import type { GitHubEvent } from '../../../shared/github.module';
import { notificationOutcome } from '../shells.module';
import type { GitHubCall, Op } from './call.type';
import { ciEvent, ciFromExit, ciFromJson, ciFromText, exitCodeOf } from './ci.util';
import { num, parseJson, safeDecode, textOf } from './fields.util';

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

/** What a result detector sees of the result: its text, whether it was an error, the structured result and the transcript's branch. */
interface ResultContext {
  text: string;
  isError: boolean;
  tur: Record<string, unknown>;
  branch?: string;
}

/** The value as an object, or undefined when it is not one. */
function objectOf(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : undefined;
}

/** The PR event of the `pr` field of `gitOperation` (action 'created' or 'merged'). */
function pullRequestEvent(call: GitHubCall, pullRequest: Record<string, unknown>): GitHubEvent {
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

/** The push event of the `push` field of `gitOperation`. */
function pushEvent(push: Record<string, unknown>): GitHubEvent {
  const event: GitHubEvent = { kind: 'push' };
  if (typeof push.branch === 'string' && push.branch) event.branch = push.branch.replace(/^(?:refs\/heads\/|origin\/)/, '');
  return event;
}

/** The event that Claude Code itself recorded in `toolUseResult.gitOperation` (the preferred source). */
function gitOperationEvent(call: GitHubCall, tur: Record<string, unknown>): GitHubEvent | undefined {
  const operation = objectOf(tur.gitOperation);
  if (!operation) return undefined;
  const pullRequest = objectOf(operation.pr);
  if (pullRequest && (pullRequest.action === 'created' || pullRequest.action === 'merged')) return pullRequestEvent(call, pullRequest);
  const push = objectOf(operation.push);
  return push && !call.noPush ? pushEvent(push) : undefined;
}

/** A detector of one kind of event in the result of a Bash call. */
type ResultDetector = (call: GitHubCall, context: ResultContext) => GitHubEvent | undefined;

/** The operation Claude Code recorded, when the call did not fail. */
const detectRecordedOperation: ResultDetector = (call, { isError, tur }) => (isError ? undefined : gitOperationEvent(call, tur));

/** `gh pr merge` that merged (not `--auto`, which only schedules it). */
const detectMerge: ResultDetector = (call, { text, isError }) => {
  if (!call.ops.includes('pr_merge') || call.auto || isError || MERGE_FAIL.test(text)) return undefined;
  const event: GitHubEvent = { kind: 'pr_merged' };
  const prNumber = call.number ?? num(/\bpull request (?:[\w.-]+\/[\w.-]+)?#(\d+)/i.exec(text)?.[1]);
  if (prNumber !== undefined) event.number = prNumber;
  if (call.repo) event.repo = call.repo;
  return event;
};

/** `gh pr create` that printed the URL of the new PR. */
const detectPrCreate: ResultDetector = (call, { text, isError }) => {
  if (!call.ops.includes('pr_create') || isError || PR_EXISTS.test(text)) return undefined;
  const match = [...text.matchAll(PR_URL)].at(-1);
  return match ? { kind: 'pr_opened', number: Number(match[2]), repo: match[1], url: match[0] } : undefined;
};

/** `gh release create` that published (not a draft) and printed the tag URL. */
const detectRelease: ResultDetector = (call, { text, isError }) => {
  if (!call.ops.includes('release_create') || call.draft || isError) return undefined;
  const match = RELEASE_URL.exec(text);
  if (!match || match[2].startsWith('untagged-')) return undefined;
  return { kind: 'release', tag: safeDecode(match[2]).slice(0, 60), repo: match[1], url: match[0] };
};

/** The commands that report CI. */
const CI_OPS: readonly Op[] = ['run_watch', 'run_view', 'pr_checks'];

/** `gh run watch|view` and `gh pr checks`: the output says, or else the exit code of gh. */
const detectCi: ResultDetector = (call, { text, isError, branch }) => {
  if (!call.ops.some((operation) => CI_OPS.includes(operation))) return undefined;
  // error without "Exit code N" (blocked, refused, interrupted): gh never ran
  const read = ciFromText(text, call.ops);
  const code = isError ? exitCodeOf(text) : 0;
  const ciResult = read === 'pending' ? undefined : (read ?? (code !== undefined ? ciFromExit(call, code) : undefined));
  return ciResult ? ciEvent(call, ciResult, branch) : undefined;
};

/** `git push` whose output shows the branch that was updated. */
const detectPush: ResultDetector = (call, { text }) => {
  if (!call.ops.includes('push') || call.noPush || PUSH_FAIL.test(text)) return undefined;
  const pushTo = PUSH_TO.exec(text);
  const match = pushTo ? PUSH_OK.exec(text.slice(pushTo.index)) : null;
  return match ? { kind: 'push', branch: match[1].replace(/^refs\/heads\//, '') } : undefined;
};

/** The detectors of a Bash call, in the order they are tried. */
const BASH_DETECTORS: ResultDetector[] = [detectRecordedOperation, detectMerge, detectPrCreate, detectRelease, detectCi, detectPush];

/** The event of a GitHub MCP tool whose operation is `pr_create`. */
function mcpPrCreate(call: GitHubCall, text: string, record: Record<string, unknown> | undefined): GitHubEvent | undefined {
  const match = [...text.matchAll(PR_URL)][0];
  const prNumber = (match ? Number(match[2]) : undefined) ?? num(record?.number);
  if (prNumber === undefined) return undefined;
  const event: GitHubEvent = { kind: 'pr_opened', number: prNumber };
  const repo = match?.[1] ?? call.repo;
  if (repo) event.repo = repo;
  if (match) event.url = match[0];
  return event;
}

/** The event of a GitHub MCP tool whose operation is `pr_merge`: JSON {"merged": true, ...}; in text, "merged" without a failure sign. */
function mcpPrMerge(call: GitHubCall, text: string, record: Record<string, unknown> | undefined): GitHubEvent | undefined {
  const merged = record ? record.merged === true : /\bmerged\b/i.test(text) && !MERGE_FAIL.test(text);
  if (!merged) return undefined;
  const event: GitHubEvent = { kind: 'pr_merged' };
  if (call.number !== undefined) event.number = call.number;
  if (call.repo) event.repo = call.repo;
  return event;
}

/** The event of a GitHub MCP tool whose operation is `push`. */
function mcpPush(call: GitHubCall): GitHubEvent {
  const event: GitHubEvent = { kind: 'push' };
  if (call.branch) event.branch = call.branch;
  return event;
}

/** The event of a GitHub MCP tool whose operation is `run_view`: the CI in its JSON answer. */
function mcpRunView(call: GitHubCall, json: unknown, branch?: string): GitHubEvent | undefined {
  if (json === undefined) return undefined;
  const ciResult = ciFromJson(json);
  return ciResult && ciResult !== 'pending' ? ciEvent(call, ciResult, branch) : undefined;
}

/** Result of a GitHub MCP tool (JSON as text). */
function mcpEvent(call: GitHubCall, text: string, isError: boolean, branch?: string): GitHubEvent | undefined {
  if (isError) return undefined;
  const json = parseJson(text);
  const record = json && typeof json === 'object' && !Array.isArray(json) ? (json as Record<string, unknown>) : undefined;
  const handlers: Partial<Record<Op, () => GitHubEvent | undefined>> = {
    pr_create: () => mcpPrCreate(call, text, record),
    pr_merge: () => mcpPrMerge(call, text, record),
    push: () => mcpPush(call),
    run_view: () => mcpRunView(call, json, branch),
  };
  return handlers[call.ops[0]]?.();
}

/** The output of the call: the content of the result, or the stdout and stderr of the structured result. */
function outputText(content: unknown, tur: Record<string, unknown>): string {
  let text = textOf(content);
  if (!text && typeof tur.stdout === 'string') text = `${tur.stdout}\n${typeof tur.stderr === 'string' ? tur.stderr : ''}`;
  return text.slice(0, 200_000);
}

/**
 * GitHub event in the result of a stored call (undefined = nothing happened, it failed or it cannot be
 * sure). `branch` = the transcript's branch, for CI without a branch in the output.
 */
export function detectGitHubResult(
  call: GitHubCall,
  result: { content: unknown; tur: Record<string, unknown>; isError: boolean; branch?: string },
): GitHubEvent | undefined {
  const context: ResultContext = {
    text: outputText(result.content, result.tur),
    isError: result.isError,
    tur: result.tur,
    branch: result.branch,
  };
  if (call.tool !== 'Bash') return mcpEvent(call, context.text, context.isError, context.branch);
  for (const detect of BASH_DETECTORS) {
    const event = detect(call, context);
    if (event) return event;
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
