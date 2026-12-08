// Reading what the Claude Code CLI prints: versions, JSON with warnings around it, and the last lines of a failure.
import { tr } from '../../shared/i18n.module';

/** The result of one call to the Claude Code CLI. */
export interface ClaudeResult {
  /** Exit code (null if it never ran or was killed). */
  code: number | null;
  stdout: string;
  stderr: string;
  /** Failure to start the process (e.g. `claude` is not on the PATH). */
  error?: string;
}

/** How many of the last output lines explain a failure. */
const FAILURE_LINES = 2;

/** "2.1.293 (Claude Code)" gives [2, 1, 293]. */
export function parseVersion(text: string): [number, number, number] | undefined {
  const match = /(\d+)\.(\d+)\.(\d+)/.exec(text);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : undefined;
}

/** Whether `version` is `min` or newer. */
export function versionAtLeast(version: string, min: string): boolean {
  const actual = parseVersion(version);
  const wanted = parseVersion(min);
  if (!actual || !wanted) return false;
  for (let part = 0; part < 3; part++) if (actual[part] !== wanted[part]) return actual[part] > wanted[part];
  return true;
}

/** Without the terminal color codes. */
export function stripAnsi(text: string): string {
  return text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '');
}

/** The parsed JSON, or undefined when the text is not JSON. */
function tryParseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * JSON of the CLI output, tolerantly: the whole output, or from the first line that opens a JSON (warnings before it), or
 * only the last line (the result format of the `--json` of the actions). undefined if nothing works.
 */
export function parseJsonOutput(stdout: string): unknown {
  const text = stripAnsi(stdout).trim();
  if (!text) return undefined;
  const whole = tryParseJson(text);
  if (whole !== undefined) return whole;
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line) => /^\s*[[{]/.test(line));
  if (start > 0) {
    const fromStart = tryParseJson(lines.slice(start).join('\n'));
    if (fromStart !== undefined) return fromStart;
  }
  return tryParseJson(lines[lines.length - 1]);
}

/** Last useful lines of the CLI output (to explain a failure). */
export function cliMessage(result: ClaudeResult): string {
  if (result.error) return result.error;
  const lines = stripAnsi(`${result.stdout}\n${result.stderr}`)
    .split(/\r?\n/)
    .map((line) => line.replace(/^[\s✘✔✗✓×]+/, '').trim())
    .filter(Boolean);
  return lines.slice(-FAILURE_LINES).join(' · ') || tr('saiu com código {0}', [result.code ?? '?']);
}
