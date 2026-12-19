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
// The ways to run a request live in `launch/`; this file keeps the request check and the service that tracks them.
import { randomUUID } from 'node:crypto';
import { isAbsolute } from 'node:path';
import { tr } from '../../shared/i18n.module';
import { attachmentsRoot, promptWithAttachments, writeAttachments, type Attachment, type AttachmentStore } from './attachments.module';
import {
  ERROR_MAX,
  FOLDER_MAX,
  HOST_PRESENCE_MS,
  KEEP_MS,
  MAX_OPEN,
  PROMPT_MAX,
  QUEUED_TIMEOUT_MS,
  SENT_TIMEOUT_MS,
} from './launch/limits.config';
import { folderProblem, launch } from './launch/runner.module';
import type { CliRunner, LaunchResult, OpenResult, Opener, SpawnHow, SpawnInfo, SpawnRequest } from './launch/types.type';

export {
  CLI_TIMEOUT_MS,
  FOLDER_MAX,
  HOST_PRESENCE_MS,
  KEEP_MS,
  OPEN_TIMEOUT_MS,
  PROMPT_MAX,
  QUEUED_TIMEOUT_MS,
  SENT_TIMEOUT_MS,
} from './launch/limits.config';
export { cliArgs, cliNote, createCliRunner, createOpener, folderProblem, launch, sessionName, spawnUrl } from './launch/runner.module';
export type {
  CliResult,
  CliRunner,
  LaunchResult,
  OpenResult,
  Opener,
  SpawnHow,
  SpawnInfo,
  SpawnRequest,
  SpawnStatus,
} from './launch/types.type';

/** Whether the folder is a usable absolute path (POSIX or Windows drive). */
function validFolder(folder: string): boolean {
  if (!folder || folder.length > FOLDER_MAX || folder.includes('\0')) return false;
  return isAbsolute(folder) || /^[A-Za-z]:[\\/]/.test(folder);
}

/** Checks the body of POST /api/spawn; returns the request or the reason for refusing it. */
export function parseSpawn(raw: unknown): SpawnRequest | { error: string } {
  const body = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const folder = typeof body.folder === 'string' ? body.folder.trim() : '';
  const prompt = typeof body.prompt === 'string' ? body.prompt.replace(/\s+$/, '') : '';
  if (!validFolder(folder)) return { error: tr('escolha uma pasta (caminho absoluto, ex.: /Users/voce/projeto)') };
  if (prompt.length > PROMPT_MAX || prompt.includes('\0')) return { error: tr('o pedido passa de {0} caracteres', [PROMPT_MAX]) };
  return { folder, prompt };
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

/** The refusal kinds of {@link SpawnSubmit}. */
type SpawnRefusal = Exclude<SpawnSubmit, { spawn: SpawnInfo }>;

/** What the helper's confirmation of one request says happened. */
function resolutionOf(item: Record<string, unknown>): LaunchResult {
  if (item.ok !== true)
    return {
      ok: false,
      error: typeof item.error === 'string' && item.error ? item.error.slice(0, ERROR_MAX) : tr('o auxiliar não abriu o app'),
    };
  const how: SpawnHow = item.how === 'cli' ? 'cli' : 'app';
  const note = typeof item.note === 'string' && item.note ? item.note.slice(0, ERROR_MAX) : undefined;
  return { ok: true, how, ...(note ? { note } : {}) };
}

/** The `results` list of a helper confirmation (anything else = empty). */
function ackList(raw: unknown): unknown[] {
  return raw && typeof raw === 'object' && Array.isArray((raw as { results?: unknown }).results)
    ? (raw as { results: unknown[] }).results
    : [];
}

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
    if (this.openCount() >= MAX_OPEN) return { error: 'too-many', reason: tr('já há {0} agentes novos esperando para abrir', [MAX_OPEN]) };
    const files = this.takeFiles(raw);
    if (!Array.isArray(files)) return files;
    const info: SpawnInfo = { id: this.opts.newId?.() ?? randomUUID(), folder: req.folder, status: 'queued' };
    const entry: Entry = { info, req, files, at: this.now() };
    this.entries.set(info.id, entry);
    if (this.opts.opener) void this.openDirect(entry, this.opts.opener);
    return { spawn: { ...info } };
  }

  /** Requests still waiting to open (queued or sent). */
  private openCount(): number {
    let open = 0;
    for (const stored of this.entries.values()) if (stored.info.status === 'queued' || stored.info.status === 'sent') open++;
    return open;
  }

  /** Takes the request's attachments out of the store; or the refusal telling why that is not possible. */
  private takeFiles(raw: unknown): Attachment[] | SpawnRefusal {
    const ids = raw && typeof raw === 'object' ? (raw as { attachments?: unknown }).attachments : undefined;
    if (ids === undefined || (Array.isArray(ids) && !ids.length)) return [];
    const store = this.opts.attachments;
    if (!store) return { error: 'invalid', reason: tr('anexos desligados') };
    const taken = store.take(ids);
    return 'error' in taken ? { error: 'invalid', reason: taken.error } : taken;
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
    for (const item of ackList(raw)) {
      const x = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
      const entry = typeof x.id === 'string' ? this.entries.get(x.id) : undefined;
      if (!entry || entry.info.status !== 'sent') continue;
      this.resolve(entry, resolutionOf(x));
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
