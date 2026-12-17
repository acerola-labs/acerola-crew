// Pure helpers of the app-server client: reading loose JSON, recognizing the guardian thread, building the approval
// request card from a server request and the apply_patch text from a fileChange item.
import { tr } from '../../../../shared/i18n.module';
import type { CodexDecision } from '../../../../shared/types.type';
import { RpcError } from './rpc.module';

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

/** A loose JSON object. */
export type Rec = Record<string, unknown>;

/** Method of the server request that asks to approve a command. */
export const COMMAND_APPROVAL = 'item/commandExecution/requestApproval';
/** Method of the server request that asks to approve a file change. */
export const FILE_APPROVAL = 'item/fileChange/requestApproval';
/** The decisions a card can send back. */
export const DECISIONS: ReadonlySet<string> = new Set<CodexDecision>(['accept', 'acceptForSession', 'decline', 'cancel']);
/** Invalid Request: the app-server uses the same code for both refusals of the resume (the message tells them apart). */
const INVALID_REQUEST = -32600;

/** The value as an object, or undefined when it is not a plain object. */
export function rec(value: unknown): Rec | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Rec) : undefined;
}

/** The value as a non-empty string, or undefined. */
export function str(value: unknown): string | undefined {
  return typeof value === 'string' && value ? value : undefined;
}

/** Thread of the automatic reviewer (guardian): it does not become an event and is not subscribed. */
export function isGuardianThread(thread: Rec | undefined): boolean {
  if (!thread) return false;
  if (thread.threadSource === 'guardian_review') return true;
  const src = rec(thread.source);
  const sub = rec(src?.subAgent) ?? rec(src?.subagent);
  return sub?.other === 'guardian' || src?.internal === 'guardian' || src?.custom === 'guardian';
}

/** Apply_patch lines of one change of a fileChange item. */
function patchLines(entry: Rec, path: string): string[] {
  const lines: string[] = [];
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
  return lines;
}

/** Patch in the apply_patch format built from the changes of a fileChange item (`changes[]`). */
export function patchFromChanges(changes: unknown): string {
  if (!Array.isArray(changes)) return '';
  const lines: string[] = [];
  for (const change of changes) {
    const entry = rec(change);
    const path = str(entry?.path);
    if (entry && path) lines.push(...patchLines(entry, path));
  }
  return lines.length ? ['*** Begin Patch', ...lines, '*** End Patch'].join('\n') : '';
}

/**
 * A command request the card shows as it is: `kind` "command" (absent counts as "command", on older servers) and without
 * `networkApprovalContext`. A network request (the card would show a command, or nothing, and "approve for this session"
 * would free the host) and a `writeStdin` (the card would not show what is going to be typed) stay with the terminal only.
 */
export function isPlainCommand(payload: Rec): boolean {
  return (
    (payload.kind === undefined || payload.kind === null || payload.kind === 'command') &&
    (payload.networkApprovalContext === undefined || payload.networkApprovalContext === null)
  );
}

/** The offered decisions that a card understands, or undefined when the field is not a list. */
export function decisionsOf(raw: unknown): CodexDecision[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return raw.filter((decision): decision is CodexDecision => typeof decision === 'string' && DECISIONS.has(decision));
}

/** Maps a failed thread/resume to its outcome. */
export function resumeFailure(err: unknown): ResumeResult {
  if (!(err instanceof RpcError) || err.code !== INVALID_REQUEST) return 'error';
  if (/no rollout found/i.test(err.message)) return 'no-rollout';
  if (/active writer/i.test(err.message)) return 'not-daemon';
  return 'error';
}

/** What the approval request of a server request is built from. */
export interface ApprovalInput {
  requestId: string | number;
  threadId: string;
  /** COMMAND_APPROVAL or FILE_APPROVAL. */
  method: string;
  payload: Rec;
  /** Stored patch of the fileChange item, if any. */
  patch: string | undefined;
}

/** The optional card fields of a command request: the command text and its folder. */
function commandFields(payload: Rec): Pick<ApprovalRequest, 'command' | 'cwd'> {
  const command = str(payload.command);
  const cwd = str(payload.cwd);
  return { ...(command ? { command } : {}), ...(cwd ? { cwd } : {}) };
}

/** Why the request asks for approval: the server's reason, or the folder a file change wants to write to. */
function reasonOf(payload: Rec, kind: ApprovalRequest['kind']): string | undefined {
  const grant = kind === 'fileChange' ? str(payload.grantRoot) : undefined;
  return str(payload.reason) ?? (grant ? tr('pede para escrever em {0}', [grant]) : undefined);
}

/** Builds the card's request from the server request payload. */
export function approvalRequestOf(input: ApprovalInput): ApprovalRequest {
  const { requestId, threadId, method, payload } = input;
  const req: ApprovalRequest = { requestId, threadId, kind: method === COMMAND_APPROVAL ? 'command' : 'fileChange' };
  if (req.kind === 'command') Object.assign(req, commandFields(payload));
  else if (input.patch) req.patch = input.patch;
  const reason = reasonOf(payload, req.kind);
  if (reason) req.reason = reason;
  const decisions = decisionsOf(payload.availableDecisions);
  if (decisions) req.decisions = decisions;
  return req;
}
