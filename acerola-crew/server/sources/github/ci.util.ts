// CI reading for the GitHub events: the result of `gh run watch|view`, `gh pr checks` and the CI tools of the GitHub MCP, from their
// output (text or JSON) or from the exit code of gh itself.
import type { GitHubEvent } from '../../../shared/github.module';
import type { GitHubCall, Op } from './call.type';
import { firstString, parseJson } from './fields.util';

/** Header of `gh run watch`/`gh run view`: "✓ main CI · 123" (X = failed, * = running). */
const RUN_HEADER = /^\s*([✓✔X✗*])\s+(\S+)\s+(.+?)\s+·\s+\d+\s*$/m;
const RUN_DONE = /\bRun (.+?) \(\d+\) completed with '(\w+)'/;
const FAILED_CONCLUSIONS = new Set(['failure', 'timed_out', 'startup_failure']);
const PENDING = /^(pending|queued|in_progress|waiting|requested|expected)$/i;
const FAILED_STATE = /^(fail|failure|error|timed_out|startup_failure)$/i;
const PASSED_STATE = /^(pass|success)$/i;

/** A CI result: passed or failed, with the branch and the workflow when known. */
export type CiResult = { result: 'passed' | 'failed'; branch?: string; workflow?: string };
/** CI reading: result, 'pending' (still running: nothing to conclude) or undefined (says nothing). */
export type CiRead = CiResult | 'pending' | undefined;

/** The result a conclusion name stands for ('success' passed; failures failed; anything else says nothing). */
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
  const failed = states.find((entry) => FAILED_STATE.test(entry.state));
  if (failed) return failed.name ? { result: 'failed', workflow: failed.name.slice(0, 40) } : { result: 'failed' };
  if (states.some((entry) => PENDING.test(entry.state))) return 'pending';
  return states.some((entry) => PASSED_STATE.test(entry.state)) ? { result: 'passed' } : undefined;
}

/** A list of checks as JSON (`gh pr checks --json`). */
function ciFromChecksList(list: unknown[]): CiRead {
  const states = list
    .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
    .map((x) => ({ name: typeof x.name === 'string' ? x.name : undefined, state: String(x.bucket ?? x.conclusion ?? x.state ?? '') }))
    .filter((entry) => entry.state);
  return aggregateChecks(states);
}

/** A finished workflow run as JSON: its conclusion, branch and workflow name. */
function ciFromRun(record: Record<string, unknown>): CiResult | undefined {
  const run = conclusion(record.conclusion);
  if (!run || (record.status !== undefined && record.status !== 'completed')) return undefined;
  const branch = firstString(record.head_branch, record.headBranch);
  const workflow = firstString(record.workflowName, record.name);
  const ciResult: CiResult = { result: run };
  if (branch) ciResult.branch = branch;
  if (workflow) ciResult.workflow = workflow.slice(0, 40);
  return ciResult;
}

/** The combined status of a commit/PR: {state, statuses: [...]}. */
function ciFromCombinedState(state: string): CiRead {
  if (state === 'success') return { result: 'passed' };
  if (state === 'failure' || state === 'error') return { result: 'failed' };
  return state === 'pending' ? 'pending' : undefined;
}

/** JSON of `gh run view --json`, `gh pr checks --json` or of the CI MCP tools. */
export function ciFromJson(json: unknown): CiRead {
  if (Array.isArray(json)) return ciFromChecksList(json);
  if (!json || typeof json !== 'object') return undefined;
  const record = json as Record<string, unknown>;
  const run = ciFromRun(record);
  if (run) return run;
  if (typeof record.status === 'string' && PENDING.test(record.status)) return 'pending';
  if (typeof record.state === 'string' && Array.isArray(record.statuses)) return ciFromCombinedState(record.state);
  if (!Array.isArray(record.check_runs)) return undefined;
  return ciFromJson(
    (record.check_runs as Array<Record<string, unknown>>).map((check) => ({
      name: check?.name,
      state: check?.status === 'completed' ? check?.conclusion : check?.status,
    })),
  );
}

/** CI from the header or the "completed with" line that `gh run watch|view` prints. */
function ciFromRunOutput(text: string): CiRead {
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
  return done && concluded ? { result: concluded, workflow: done[1].slice(0, 40) } : undefined;
}

/** CI from the lines of a run output: a JSON object in one of the first lines, or a bare conclusion in the first. */
function ciFromRunLines(lines: string[], ops: readonly Op[]): CiRead {
  for (const line of lines.slice(0, 20)) {
    const json = parseJson(line);
    if (json && !Array.isArray(json)) {
      const ciResult = ciFromJson(json);
      if (ciResult) return ciResult;
    }
  }
  // gh run view --json conclusion --jq .conclusion → "success"
  const concluded = lines.length ? conclusion(lines[0]) : undefined;
  return concluded && ops.includes('run_view') ? { result: concluded } : undefined;
}

/** CI from the text of `gh pr checks`: the summary lines, or the tab-separated lines of the no-TTY output. */
function ciFromChecksText(text: string, lines: string[]): CiRead {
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

/** CI result from the output of gh run watch/view, gh pr checks or of an MCP tool. */
export function ciFromText(text: string, ops: readonly Op[]): CiRead {
  const run = ops.includes('run_watch') || ops.includes('run_view');
  if (run) {
    const fromRun = ciFromRunOutput(text);
    if (fromRun) return fromRun;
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
    const fromLines = ciFromRunLines(lines, ops);
    if (fromLines) return fromLines;
  }
  return ops.includes('pr_checks') ? ciFromChecksText(text, lines) : undefined;
}

/** Exit code of the foreground command ("Exit code 1" at the start of the error result). */
export function exitCodeOf(text: string): number | undefined {
  const match = /^Exit code (\d+)/.exec(text.trimStart());
  return match ? Number(match[1]) : undefined;
}

/** CI from the exit code of gh itself (gh run watch --exit-status, gh pr checks). */
export function ciFromExit(call: GitHubCall, code: number): CiResult | undefined {
  if (!call.ciExit || code >= 128) return undefined; // killed by a signal: nothing is known
  if (call.ops.includes('run_watch')) return { result: code === 0 ? 'passed' : 'failed' };
  // gh pr checks: 1 = some failed, 8 = pending
  if (code === 8) return undefined;
  return { result: code === 0 ? 'passed' : 'failed' };
}

/** CI event: the branch from the output, else the PR of the checks, else the branch of the transcript. */
export function ciEvent(call: GitHubCall, ciResult: CiResult, fallbackBranch?: string): GitHubEvent {
  const event: GitHubEvent = { kind: ciResult.result === 'passed' ? 'ci_passed' : 'ci_failed' };
  if (ciResult.workflow) event.workflow = ciResult.workflow;
  if (ciResult.branch) event.branch = ciResult.branch;
  else if (call.number !== undefined && (call.ops.includes('pr_checks') || call.tool !== 'Bash')) event.number = call.number;
  else if (fallbackBranch) event.branch = fallbackBranch;
  if (call.repo) event.repo = call.repo;
  return event;
}
