// Ways to run a spawn request on this computer: `claude --bg`, the app's link and the folder check.
// Plain Node with no dependencies: it is also imported by the host helper (via tsx).
import { execFile } from 'node:child_process';
import { statSync } from 'node:fs';
import { tr } from '../../../shared/i18n.module';
import { claudeLaunch } from '../../claude-bin.util';
import { CLI_TIMEOUT_MS, ERROR_MAX, NAME_MAX, OPEN_TIMEOUT_MS } from './limits.config';
import type { CliRunner, LaunchResult, Opener, SpawnRequest } from './types.type';

/** The link the Claude app understands (claude://code/new; `q` = request already written). */
export function spawnUrl(req: SpawnRequest): string {
  const params = new URLSearchParams();
  params.set('folder', req.folder);
  if (req.prompt.trim()) params.set('q', req.prompt);
  params.set('source', 'crew');
  return `claude://code/new?${params.toString().replace(/\+/g, '%20')}`;
}

/** First non-blank line of a text, trimmed (empty when there is none). */
function firstNonBlankLine(text: string | undefined): string | undefined {
  return (text ?? '')
    .split('\n')
    .map((rawLine) => rawLine.trim())
    .find(Boolean);
}

/** Name of the background session: "Crew: " + start of the first line of the request. */
export function sessionName(prompt: string): string {
  const line = firstNonBlankLine(prompt) ?? '';
  const cut = line.length > NAME_MAX ? `${line.slice(0, NAME_MAX - 1)}…` : line;
  return cut ? `Crew: ${cut}` : 'Crew';
}

/** Arguments of `claude`: the request after `--` (a request "doctor" or "-x" is still a request). */
export function cliArgs(req: SpawnRequest): string[] {
  const args = ['--bg', '-n', sessionName(req.prompt)];
  return req.prompt.trim() ? [...args, '--', req.prompt] : args;
}

/** `claude --bg` in the request's folder; returns the short id it prints ("backgrounded · 7eacc670 · name"). */
export function createCliRunner(bin: string, timeoutMs = CLI_TIMEOUT_MS): CliRunner {
  return (req) =>
    new Promise((resolve) => {
      // Launcher of npm/bun on Windows: runs the real program; an unknown .cmd, through cmd.exe, escaped.
      const run = claudeLaunch(bin, cliArgs(req));
      const opts = {
        cwd: req.folder,
        timeout: timeoutMs,
        windowsHide: true,
        windowsVerbatimArguments: run.verbatim,
        encoding: 'utf8',
      } as const;
      const child = execFile(run.file, run.args, opts, (err, out, stderr) => {
        const id = /backgrounded\s*·\s*([\w-]+)/.exec(out ?? '')?.[1];
        if (!err && id) return resolve({ ok: true, id });
        const line = [stderr, out, err?.message].map(firstNonBlankLine).find(Boolean);
        resolve({ ok: false, error: (line ?? tr('o claude não começou a sessão')).slice(0, ERROR_MAX) });
      });
      child.stdin?.end();
    });
}

/** Sentence for the screen when `claude --bg` did not run. */
export function cliNote(error: string): string {
  return /not trusted/i.test(error)
    ? tr('a pasta ainda não é confiável para o Claude Code: rode `claude` nela uma vez no computador e aceite o aviso')
    : error;
}

/** Runs in the background; if that fails, opens the app's screen filled in (and says why). */
export async function launch(req: SpawnRequest, open: Opener, cli?: CliRunner): Promise<LaunchResult> {
  let note: string | undefined;
  if (cli) {
    const cliResult = await cli(req).catch((err: unknown) => ({ ok: false as const, error: String((err as Error)?.message ?? err) }));
    if (cliResult.ok) return { ok: true, how: 'cli' };
    note = cliNote(cliResult.error);
  }
  const openResult = await open(spawnUrl(req)).catch(() => ({ ok: false as const, error: tr('falhou ao abrir o app') }));
  if (!openResult.ok)
    return note ? { ok: false, error: tr('{0}; e o app não abriu ({1})', [note, openResult.error]).slice(0, ERROR_MAX) } : openResult;
  return note ? { ok: true, how: 'app', note } : { ok: true, how: 'app' };
}

/** The folder exists on this computer (the helper checks before opening; Docker cannot see the host's folders). */
export function folderProblem(folder: string, stat: (target: string) => { isDirectory(): boolean } = statSync): string | undefined {
  try {
    return stat(folder).isDirectory() ? undefined : tr('não é uma pasta');
  } catch {
    return tr('pasta não encontrada neste computador');
  }
}

/** `open`/`xdg-open`/`start` without a shell. */
export function createOpener(platform: NodeJS.Platform = process.platform, timeoutMs = OPEN_TIMEOUT_MS): Opener {
  const [bin, pre] = platform === 'darwin' ? ['open', []] : platform === 'win32' ? ['cmd', ['/c', 'start', '""']] : ['xdg-open', []];
  return (url) =>
    new Promise((resolve) => {
      execFile(bin, [...pre, url], { timeout: timeoutMs, windowsHide: true, encoding: 'utf8' }, (err, _out, stderr) => {
        if (!err) return resolve({ ok: true });
        const line = (stderr || err.message || '').split('\n').find((rawLine) => rawLine.trim()) ?? tr('falhou');
        resolve({ ok: false, error: `${bin}: ${line.trim()}`.slice(0, ERROR_MAX) });
      });
    });
}
