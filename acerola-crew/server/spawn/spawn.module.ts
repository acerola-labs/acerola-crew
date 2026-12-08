// New agent started from the office. The way it runs by itself: a background session of Claude Code
// (`claude --bg -n <name> -- <request>`, in the chosen folder), which starts right away, shows up in the office like any
// session and receives messages and permission requests through Crew (`claude attach <id>` opens in the Mac terminal).
// Claude Code only does that in a folder that is already trusted by it (the trust warning was accepted in the terminal);
// if the folder is not, or `claude` is not here, it falls back to the link `claude://code/new?folder=<folder>&q=<request>`
// (the one from "New Claude Code Session Here" in Finder), which opens the app's new-session screen filled in: then it
// starts when the person presses Enter there. Whoever runs it must be on the app's computer:
// - Node mode: the server itself;
// - Docker: the host helper (scripts/codex-bridge.ts, npm run codex:bridge) fetches the requests at
//   POST /api/host/spawn/poll, checks the folder, runs it and confirms at POST /api/host/spawn/ack.
// Attachments (spawn/attachments.ts): whoever runs it writes the files to ~/.crew/attachments/ and puts the paths at the
// end of the request. No shell (execFile), with a deadline, and the request goes after `--` (it never becomes an option
// or a subcommand).
// Plain Node with no dependencies: it is also imported by the host helper (via tsx).
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { statSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { tr } from '../../shared/i18n.module';
import { claudeLaunch } from '../claude-bin.util';
import { attachmentsRoot, promptWithAttachments, writeAttachments, type Attachment, type AttachmentStore } from './attachments.module';

/** Maximum size of the request (the whole link goes through the command line of `open`). */
export const PROMPT_MAX = 8_000;
/** Maximum length of the folder path of a request. */
export const FOLDER_MAX = 1_024;
/** Deadline of `open`. */
export const OPEN_TIMEOUT_MS = 10_000;
/** Deadline of `claude --bg` (it starts the background service the first time and comes back). */
export const CLI_TIMEOUT_MS = 30_000;
const NAME_MAX = 48;
/** The helper counts as present until this long after its last round. */
export const HOST_PRESENCE_MS = 10_000;
/**
 * A request that was fetched but not confirmed becomes a failure; so does one nobody fetched. Whoever runs it may take
 * `claude --bg` plus `open` (CLI_TIMEOUT_MS + OPEN_TIMEOUT_MS): the "fetched" deadline covers both with some slack, and
 * the page waits longer than the sum of the two deadlines (client/src/ui/spawn.ts), so it never says "not confirmed"
 * about something that still opens.
 */
export const SENT_TIMEOUT_MS = CLI_TIMEOUT_MS + OPEN_TIMEOUT_MS + 10_000;
/** A request nobody fetched from the helper within this time becomes a failure. */
export const QUEUED_TIMEOUT_MS = 30_000;
/** Resolved requests stay this long for the GET. */
export const KEEP_MS = 10 * 60_000;
const MAX_OPEN = 5;
const ERROR_MAX = 300;

/** A request to start a new agent: the folder to work in and the first message. */
export interface SpawnRequest {
  folder: string;
  prompt: string;
}

/** Lifecycle of a spawn request: queued, sent to the helper, opened, or failed. */
export type SpawnStatus = 'queued' | 'sent' | 'opened' | 'failed';

/** How it opened: `cli` = already running in the background; `app` = the app's screen filled in, waiting for Enter on the Mac. */
export type SpawnHow = 'cli' | 'app';

/** The state of a spawn request as the page sees it. */
export interface SpawnInfo {
  id: string;
  folder: string;
  status: SpawnStatus;
  error?: string;
  how?: SpawnHow;
  /** With how `app` after trying `claude --bg`: why it did not run by itself. */
  note?: string;
}

/** Outcome of opening a URL: ok, or the error text. */
export type OpenResult = { ok: true } | { ok: false; error: string };
/** Opens a URL in the operating system, returning whether it worked. */
export type Opener = (url: string) => Promise<OpenResult>;
/** Outcome of running `claude --bg`: the session id, or the error text. */
export type CliResult = { ok: true; id: string } | { ok: false; error: string };
/** Runs the request as a background session of Claude Code. */
export type CliRunner = (req: SpawnRequest) => Promise<CliResult>;
/** Outcome of launching a request: how it opened, with an optional note, or the error text. */
export type LaunchResult = { ok: true; how: SpawnHow; note?: string } | { ok: false; error: string };

/** Checks the body of POST /api/spawn; returns the request or the reason for refusing it. */
export function parseSpawn(raw: unknown): SpawnRequest | { error: string } {
  const body = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const folder = typeof body.folder === 'string' ? body.folder.trim() : '';
  const prompt = typeof body.prompt === 'string' ? body.prompt.replace(/\s+$/, '') : '';
  if (!folder || folder.length > FOLDER_MAX || folder.includes('\0') || !(isAbsolute(folder) || /^[A-Za-z]:[\\/]/.test(folder))) {
    return { error: tr('escolha uma pasta (caminho absoluto, ex.: /Users/voce/projeto)') };
  }
  if (prompt.length > PROMPT_MAX || prompt.includes('\0')) return { error: tr('o pedido passa de {0} caracteres', [PROMPT_MAX]) };
  return { folder, prompt };
}

/** The link the Claude app understands (claude://code/new; `q` = request already written). */
export function spawnUrl(req: SpawnRequest): string {
  const params = new URLSearchParams();
  params.set('folder', req.folder);
  if (req.prompt.trim()) params.set('q', req.prompt);
  params.set('source', 'crew');
  return `claude://code/new?${params.toString().replace(/\+/g, '%20')}`;
}

/** Name of the background session: "Crew: " + start of the first line of the request. */
export function sessionName(prompt: string): string {
  const line =
    prompt
      .split('\n')
      .map((rawLine) => rawLine.trim())
      .find(Boolean) ?? '';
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
        const line = [stderr, out, err?.message]
          .map((text) =>
            (text ?? '')
              .split('\n')
              .map((rawLine) => rawLine.trim())
              .find(Boolean),
          )
          .find(Boolean);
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

interface Entry {
  info: SpawnInfo;
  req: SpawnRequest;
  files: Attachment[];
  at: number;
}

/** One request for the host helper, with the attachments in base64. */
export interface PolledSpawn extends SpawnRequest {
  id: string;
  files: Array<{ name: string; type: string; data: string }>;
}

/** Options for SpawnService: how to open, run and store requests, and which clock and id source to use. */
export interface SpawnServiceOptions {
  /** Node mode: opens here. Absent (Docker): stays in the queue for the host helper. */
  opener?: Opener;
  /** Node mode: runs in the background before falling back to the app (absent = only the app). */
  cli?: CliRunner;
  /** Checks the folder before opening in direct mode (default: statSync). */
  folderProblem?: (folder: string) => string | undefined;
  /** Attachments sent before the request (POST /api/spawn/attachments); absent = requests without attachments. */
  attachments?: AttachmentStore;
  /** Direct mode: writes the attachments and returns the paths (default: ~/.crew/attachments/). */
  writeFiles?: (spawnId: string, files: readonly Attachment[]) => string[];
  now?: () => number;
  newId?: () => string;
}

/** Result of submitting a request: the new spawn, or an error kind with the reason. */
export type SpawnSubmit = { spawn: SpawnInfo } | { error: 'invalid' | 'unavailable' | 'too-many'; reason: string };

/** Keeps the spawn requests of the office: queues them for the host helper or opens them directly, and tracks their status. */
export class SpawnService {
  private readonly entries = new Map<string, Entry>();
  private hostSeenAt = -Infinity;
  private readonly now: () => number;

  constructor(private readonly opts: SpawnServiceOptions = {}) {
    this.now = opts.now ?? Date.now;
  }

  /** Can open now: direct mode, or the host helper was seen a moment ago. */
  available(): boolean {
    return !!this.opts.opener || this.now() - this.hostSeenAt <= HOST_PRESENCE_MS;
  }

  mode(): 'direct' | 'host' {
    return this.opts.opener ? 'direct' : 'host';
  }

  submit(raw: unknown): SpawnSubmit {
    this.prune();
    const req = parseSpawn(raw);
    if ('error' in req) return { error: 'invalid', reason: req.error };
    if (!this.available()) {
      return {
        error: 'unavailable',
        reason: tr('o auxiliar do computador não está rodando: deixe npm run codex:bridge no ar (o Crew está no Docker)'),
      };
    }
    let open = 0;
    for (const stored of this.entries.values()) if (stored.info.status === 'queued' || stored.info.status === 'sent') open++;
    if (open >= MAX_OPEN) return { error: 'too-many', reason: tr('já há {0} agentes novos esperando para abrir', [MAX_OPEN]) };
    const ids = raw && typeof raw === 'object' ? (raw as { attachments?: unknown }).attachments : undefined;
    let files: Attachment[] = [];
    if (ids !== undefined && !(Array.isArray(ids) && !ids.length)) {
      if (!this.opts.attachments) return { error: 'invalid', reason: tr('anexos desligados') };
      const taken = this.opts.attachments.take(ids);
      if ('error' in taken) return { error: 'invalid', reason: taken.error };
      files = taken;
    }
    const info: SpawnInfo = { id: this.opts.newId?.() ?? randomUUID(), folder: req.folder, status: 'queued' };
    const entry: Entry = { info, req, files, at: this.now() };
    this.entries.set(info.id, entry);
    if (this.opts.opener) void this.openDirect(entry, this.opts.opener);
    return { spawn: { ...info } };
  }

  get(id: string): SpawnInfo | undefined {
    this.prune();
    const entry = this.entries.get(id);
    return entry && { ...entry.info };
  }

  /** Helper round: marks presence and hands out the requests in the queue (it builds the link: it does not open one coming from outside). */
  poll(): PolledSpawn[] {
    this.hostSeenAt = this.now();
    this.prune();
    const out: PolledSpawn[] = [];
    for (const entry of this.entries.values()) {
      if (entry.info.status !== 'queued') continue;
      entry.info.status = 'sent';
      entry.at = this.now();
      const files = entry.files.map((file) => ({ name: file.name, type: file.type, data: file.data.toString('base64') }));
      this.dropFiles(entry);
      out.push({ id: entry.info.id, folder: entry.req.folder, prompt: entry.req.prompt, files });
    }
    return out;
  }

  ack(raw: unknown): void {
    this.hostSeenAt = this.now();
    const list =
      raw && typeof raw === 'object' && Array.isArray((raw as { results?: unknown }).results)
        ? (raw as { results: unknown[] }).results
        : [];
    for (const item of list) {
      const x = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
      const entry = typeof x.id === 'string' ? this.entries.get(x.id) : undefined;
      if (!entry || entry.info.status !== 'sent') continue;
      const how: SpawnHow = x.how === 'cli' ? 'cli' : 'app';
      const note = typeof x.note === 'string' && x.note ? x.note.slice(0, ERROR_MAX) : undefined;
      this.resolve(
        entry,
        x.ok === true
          ? { ok: true, how, ...(note ? { note } : {}) }
          : { ok: false, error: typeof x.error === 'string' && x.error ? x.error.slice(0, ERROR_MAX) : tr('o auxiliar não abriu o app') },
      );
    }
  }

  private async openDirect(entry: Entry, opener: Opener): Promise<void> {
    entry.info.status = 'sent';
    const problem = (this.opts.folderProblem ?? folderProblem)(entry.req.folder);
    if (problem) return this.resolve(entry, { ok: false, error: problem });
    let paths: string[];
    try {
      paths = (this.opts.writeFiles ?? ((id, files) => writeAttachments(attachmentsRoot(), id, files)))(entry.info.id, entry.files);
    } catch (err) {
      return this.resolve(entry, {
        ok: false,
        error: tr('não deu para gravar os anexos ({0})', [(err as Error).message]).slice(0, ERROR_MAX),
      });
    } finally {
      this.dropFiles(entry);
    }
    const req = { folder: entry.req.folder, prompt: promptWithAttachments(entry.req.prompt, paths) };
    this.resolve(entry, await launch(req, opener, this.opts.cli));
  }

  /** The request's attachments leave memory (and the AttachmentStore's ceiling). */
  private dropFiles(entry: Entry): void {
    this.opts.attachments?.release(entry.files.reduce((total, file) => total + file.data.length, 0));
    entry.files = [];
  }

  private resolve(entry: Entry, result: OpenResult | LaunchResult): void {
    this.dropFiles(entry);
    entry.info.status = result.ok ? 'opened' : 'failed';
    if (!result.ok) entry.info.error = result.error;
    else if ('how' in result) {
      entry.info.how = result.how;
      if (result.note) entry.info.note = result.note;
    }
    entry.at = this.now();
  }

  private prune(): void {
    const now = this.now();
    for (const [id, entry] of this.entries) {
      const age = now - entry.at;
      if (entry.info.status === 'queued' && age > QUEUED_TIMEOUT_MS)
        this.resolve(entry, { ok: false, error: tr('o auxiliar do computador não buscou o pedido') });
      else if (entry.info.status === 'sent' && age > SENT_TIMEOUT_MS)
        this.resolve(entry, { ok: false, error: tr('o auxiliar do computador não confirmou') });
      else if ((entry.info.status === 'opened' || entry.info.status === 'failed') && age > KEEP_MS) this.entries.delete(id);
    }
  }
}
