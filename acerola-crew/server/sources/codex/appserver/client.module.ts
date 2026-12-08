// Client of the Codex app-server (spec 8.2) over a pair of streams: the stdout/stdin of the `codex app-server proxy`,
// which relays bytes to the AF_UNIX socket of the shared daemon. This module does not create a process nor check the
// daemon (that is the service's job): only WebSocket (`GET /rpc`, waits for the 101) + JSON-RPC, initialize/initialized,
// discovery and subscription of threads and the command and file approval requests.
//
// Only `item/commandExecution/requestApproval` (for a command: neither network nor writeStdin) and
// `item/fileChange/requestApproval` become events, and only they can be answered. Any other server request
// (questions, permissions, dynamic tools, token renewal, attestation, MCP elicitation, v1 approvals) NEVER gets an
// answer: the first answer wins, and an answer from Crew would break the TUI session.
import { EventEmitter } from 'node:events';
import { tr } from '../../../../shared/i18n.module';
import type { CodexDecision } from '../../../../shared/types.type';
import { RpcError, RpcPeer } from './rpc.module';
import { WsConnection } from './ws.module';

/** Notifications Crew does not use (text deltas, command output, audio): the app-server does not even send them. */
export const OPT_OUT_NOTIFICATIONS: readonly string[] = [
  'item/agentMessage/delta',
  'item/plan/delta',
  'item/reasoning/summaryTextDelta',
  'item/reasoning/summaryPartAdded',
  'item/reasoning/textDelta',
  'item/commandExecution/outputDelta',
  'item/commandExecution/terminalInteraction',
  'item/fileChange/outputDelta',
  'item/mcpToolCall/progress',
  'command/exec/outputDelta',
  'process/outputDelta',
  'turn/diff/updated',
  'thread/realtime/outputAudio/delta',
  'thread/realtime/transcript/delta',
  'thread/realtime/item/transcript/delta',
];

const COMMAND_APPROVAL = 'item/commandExecution/requestApproval';
const FILE_APPROVAL = 'item/fileChange/requestApproval';
const DECISIONS: ReadonlySet<string> = new Set<CodexDecision>(['accept', 'acceptForSession', 'decline', 'cancel']);
/** Invalid Request: the app-server uses the same code for both refusals of the resume (the message tells them apart). */
const INVALID_REQUEST = -32600;
const LIST_LIMIT = 100;
const MAX_LIST_PAGES = 50;
/** Stored fileChange item patches (to build the file request). */
const MAX_PATCHES = 200;

/** An approval request from Codex (a command or a file change) that the card can answer. */
export interface ApprovalRequest {
  requestId: string | number;
  threadId: string;
  kind: 'command' | 'fileChange';
  command?: string;
  cwd?: string;
  reason?: string;
  /** Patch of the item (fileChange), when the app-server sent it in item/started. */
  patch?: string;
  /** Decisions offered (`availableDecisions`, only the four of CodexDecision), when the app-server sent them. */
  decisions?: CodexDecision[];
}

/** Outcome of resuming a thread: ok, no rollout, not a daemon thread, or another error. */
export type ResumeResult = 'ok' | 'no-rollout' | 'not-daemon' | 'error';

type Rec = Record<string, unknown>;

function rec(value: unknown): Rec | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Rec) : undefined;
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value ? value : undefined;
}

function errMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Thread of the automatic reviewer (guardian): it does not become an event and is not subscribed. */
export function isGuardianThread(thread: Rec | undefined): boolean {
  if (!thread) return false;
  if (thread.threadSource === 'guardian_review') return true;
  const src = rec(thread.source);
  const sub = rec(src?.subAgent) ?? rec(src?.subagent);
  return sub?.other === 'guardian' || src?.internal === 'guardian' || src?.custom === 'guardian';
}

/** Patch in the apply_patch format built from the changes of a fileChange item (`changes[]`). */
export function patchFromChanges(changes: unknown): string {
  if (!Array.isArray(changes)) return '';
  const lines: string[] = [];
  for (const change of changes) {
    const entry = rec(change);
    const path = str(entry?.path);
    if (!entry || !path) continue;
    const kind = rec(entry.kind);
    if (kind?.type === 'add') lines.push(`*** Add File: ${path}`);
    else if (kind?.type === 'delete') lines.push(`*** Delete File: ${path}`);
    else {
      lines.push(`*** Update File: ${path}`);
      const moveTo = str(kind?.move_path);
      if (moveTo) lines.push(`*** Move to: ${moveTo}`);
    }
    const diff = str(entry.diff);
    if (diff) lines.push(diff.replace(/\n$/, ''));
  }
  return lines.length ? ['*** Begin Patch', ...lines, '*** End Patch'].join('\n') : '';
}

/**
 * A command request the card shows as it is: `kind` "command" (absent counts as "command", on older servers) and without
 * `networkApprovalContext`. A network request (the card would show a command, or nothing, and "approve for this session"
 * would free the host) and a `writeStdin` (the card would not show what is going to be typed) stay with the terminal only.
 */
function isPlainCommand(payload: Rec): boolean {
  return (
    (payload.kind === undefined || payload.kind === null || payload.kind === 'command') &&
    (payload.networkApprovalContext === undefined || payload.networkApprovalContext === null)
  );
}

function decisionsOf(raw: unknown): CodexDecision[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return raw.filter((decision): decision is CodexDecision => typeof decision === 'string' && DECISIONS.has(decision));
}

function resumeFailure(err: unknown): ResumeResult {
  if (!(err instanceof RpcError) || err.code !== INVALID_REQUEST) return 'error';
  if (/no rollout found/i.test(err.message)) return 'no-rollout';
  if (/active writer/i.test(err.message)) return 'not-daemon';
  return 'error';
}

const patchKey = (threadId: string, itemId: string): string => `${threadId}\n${itemId}`;

/**
 * One connection to the app-server of an account. Events: 'approval' (ApprovalRequest), 'approvalResolved'
 * ({ requestId }), 'threadStarted' (threadId), 'threadClosed' (threadId), 'threadActivity' (threadId: any
 * notification or server request with the threadId, except thread/closed) and 'close' (reason), once only.
 */
export class CodexAppServerClient extends EventEmitter {
  private ws?: WsConnection;
  private rpc?: RpcPeer;
  private starting?: Promise<void>;
  private ready = false;
  private closedReason?: string;
  /** Open approval requests, by the ORIGINAL id (0 and "0" are distinct requests); `answered` = we already answered. */
  private readonly approvals = new Map<string | number, { threadId: string; answered: boolean }>();
  /** "<threadId>\n<itemId>" → patch of the fileChange item. */
  private readonly patches = new Map<string, string>();
  /** Threads we stopped following (unsubscribe started): their `serverRequest/resolved` no longer comes, so a new request does not become a card. */
  private readonly released = new Set<string>();

  constructor(private readonly opts: { input: NodeJS.ReadableStream; output: NodeJS.WritableStream; clientName: string; version: string }) {
    super();
  }

  /** WebSocket handshake (`GET /rpc`, waits for the 101) + initialize/initialized. On failure: rejects and emits 'close'. */
  start(): Promise<void> {
    this.starting ??= this.open();
    return this.starting;
  }

  /** Ids of the threads loaded in the daemon (all the pages). */
  async listLoadedThreads(): Promise<string[]> {
    const ids: string[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < MAX_LIST_PAGES; page++) {
      const res = rec(await this.request('thread/loaded/list', cursor ? { cursor, limit: LIST_LIMIT } : { limit: LIST_LIMIT }));
      for (const id of Array.isArray(res?.data) ? res.data : []) if (typeof id === 'string' && id && !ids.includes(id)) ids.push(id);
      cursor = str(res?.nextCursor);
      if (!cursor) break;
    }
    return ids;
  }

  /**
   * Heartbeat: a cheap request with no effect (thread/loaded/list of 1). Any answer counts, even an error from the daemon
   * (it answered). Rejects without a connection, with the connection closed or without an answer within the RpcPeer's deadline.
   */
  async ping(): Promise<void> {
    try {
      await this.request('thread/loaded/list', { limit: 1 });
    } catch (err) {
      if (!(err instanceof RpcError)) throw err;
    }
  }

  /** Subscribes the connection to a loaded thread (rejoin), without overrides. Never rejects. */
  async resumeThread(threadId: string): Promise<ResumeResult> {
    // The replay of the open requests may come before the resume answer: the thread has to count again already.
    this.released.delete(threadId);
    let res: unknown;
    try {
      // No overrides: with diverging overrides the app-server may end and reload an idle thread.
      res = await this.request('thread/resume', { threadId, excludeTurns: true });
    } catch (err) {
      return resumeFailure(err);
    }
    if (!isGuardianThread(rec(rec(res)?.thread))) return 'ok';
    // The automatic reviewer does not ask the user for approval: do not hold the loaded thread.
    await this.unsubscribe(threadId);
    return 'not-daemon';
  }

  /** Leaves the thread (the daemon unloads it when nobody else holds it). Closes its open requests. Never rejects. */
  async unsubscribe(threadId: string): Promise<void> {
    this.released.add(threadId);
    this.dropThread(threadId);
    try {
      await this.request('thread/unsubscribe', { threadId });
    } catch {
      // notLoaded/notSubscribed or the connection closed: there is nothing to undo.
    }
  }

  /** Answers an open approval request with the original id. Unknown, already answered or resolved request: nothing. */
  respond(requestId: string | number, decision: CodexDecision): void {
    const open = this.approvals.get(requestId);
    const rpc = this.rpc;
    if (!open || open.answered || !rpc || !this.ready || this.closedReason !== undefined || !DECISIONS.has(decision)) return;
    open.answered = true;
    rpc.respond(requestId, { decision });
  }

  close(): void {
    this.finish(tr('fechada pelo Crew'));
  }

  private async open(): Promise<void> {
    if (this.closedReason !== undefined) throw new Error(this.closedReason);
    const connection = new WsConnection(this.opts.input, this.opts.output);
    const rpc = new RpcPeer((text) => connection.send(text));
    this.ws = connection;
    this.rpc = rpc;
    rpc.onNotification((method, params) => this.onNotification(method, params));
    rpc.onRequest((id, method, params) => this.onServerRequest(id, method, params));
    connection.on('message', (text: string) => {
      try {
        rpc.handle(text);
      } catch (err) {
        this.finish(tr('falha ao tratar mensagem do app-server ({0})', [errMessage(err)]));
      }
    });
    connection.on('close', (reason: string) => this.finish(reason));
    await new Promise<void>((resolveOpen, fail) => {
      connection.once('open', resolveOpen);
      connection.once('close', (reason: string) => fail(new Error(reason)));
    });
    try {
      await rpc.request('initialize', {
        clientInfo: { name: this.opts.clientName, version: this.opts.version },
        capabilities: { optOutNotificationMethods: [...OPT_OUT_NOTIFICATIONS] },
      });
    } catch (err) {
      this.finish(tr('initialize recusado ({0})', [errMessage(err)]));
    }
    if (this.closedReason !== undefined) throw new Error(this.closedReason);
    rpc.notify('initialized');
    this.ready = true;
  }

  private request(method: string, params: unknown): Promise<unknown> {
    if (!this.rpc || !this.ready || this.closedReason !== undefined) return Promise.reject(new Error(tr('sem conexão com o app-server')));
    return this.rpc.request(method, params);
  }

  private onNotification(method: string, params: unknown): void {
    const payload = rec(params);
    if (!payload) return;
    const active = str(payload.threadId);
    if (active && method !== 'thread/closed') this.emit('threadActivity', active);
    switch (method) {
      case 'thread/started': {
        const thread = rec(payload.thread);
        const id = str(thread?.id);
        if (id && !isGuardianThread(thread)) this.emit('threadStarted', id);
        return;
      }
      case 'thread/closed': {
        const id = str(payload.threadId);
        if (!id) return;
        this.dropThread(id);
        this.emit('threadClosed', id);
        return;
      }
      case 'serverRequest/resolved': {
        const requestId = payload.requestId;
        if ((typeof requestId === 'number' || typeof requestId === 'string') && this.approvals.delete(requestId)) {
          this.emit('approvalResolved', { requestId });
        }
        return;
      }
      case 'item/started':
      case 'item/completed': {
        const item = rec(payload.item);
        const threadId = str(payload.threadId);
        const itemId = str(item?.id);
        if (item?.type !== 'fileChange' || !threadId || !itemId) return;
        if (method === 'item/completed') this.patches.delete(patchKey(threadId, itemId));
        else this.remember(patchKey(threadId, itemId), patchFromChanges(item.changes));
        return;
      }
      case 'item/fileChange/patchUpdated': {
        const threadId = str(payload.threadId);
        const itemId = str(payload.itemId);
        if (threadId && itemId) this.remember(patchKey(threadId, itemId), patchFromChanges(payload.changes));
        return;
      }
      default:
        return;
    }
  }

  private onServerRequest(id: number | string, method: string, params: unknown): void {
    const payload = rec(params);
    const threadId = str(payload?.threadId);
    if (threadId) this.emit('threadActivity', threadId);
    // Only command and file approval; the rest gets no answer (the terminal counts).
    if (method !== COMMAND_APPROVAL && method !== FILE_APPROVAL) return;
    // The same id again is the replay of the resume: one request only.
    if (!payload || !threadId || this.approvals.has(id) || this.released.has(threadId)) return;
    if (method === COMMAND_APPROVAL && !isPlainCommand(payload)) return;
    this.approvals.set(id, { threadId, answered: false });
    const req: ApprovalRequest = { requestId: id, threadId, kind: method === COMMAND_APPROVAL ? 'command' : 'fileChange' };
    if (req.kind === 'command') {
      const command = str(payload.command);
      if (command) req.command = command;
      const cwd = str(payload.cwd);
      if (cwd) req.cwd = cwd;
    } else {
      const patch = this.patches.get(patchKey(threadId, str(payload.itemId) ?? ''));
      if (patch) req.patch = patch;
    }
    const grant = req.kind === 'fileChange' ? str(payload.grantRoot) : undefined;
    const reason = str(payload.reason) ?? (grant ? tr('pede para escrever em {0}', [grant]) : undefined);
    if (reason) req.reason = reason;
    const decisions = decisionsOf(payload.availableDecisions);
    if (decisions) req.decisions = decisions;
    this.emit('approval', req);
  }

  private remember(key: string, patch: string): void {
    this.patches.delete(key);
    this.patches.set(key, patch);
    while (this.patches.size > MAX_PATCHES) {
      const oldest = this.patches.keys().next();
      if (oldest.done) break;
      this.patches.delete(oldest.value);
    }
  }

  /** The thread left (it closed or we stopped following it): its resolved no longer comes, so the open requests close here. */
  private dropThread(threadId: string): void {
    for (const [requestId, open] of [...this.approvals]) {
      if (open.threadId !== threadId) continue;
      this.approvals.delete(requestId);
      this.emit('approvalResolved', { requestId });
    }
    for (const key of [...this.patches.keys()]) if (key.startsWith(`${threadId}\n`)) this.patches.delete(key);
  }

  private finish(reason: string): void {
    if (this.closedReason !== undefined) return;
    this.closedReason = reason;
    this.ready = false;
    this.approvals.clear();
    this.patches.clear();
    this.rpc?.close(reason);
    this.ws?.close();
    this.emit('close', reason);
  }
}
