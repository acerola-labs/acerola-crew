// Deliveries: the end of each request in which an agent worked, the way a BA would receive it. Read from the transcripts of the
// recent sessions (the terminal history): a request starts at your prompt and ends at the next prompt (or at the end of the
// file, if the agent is no longer working). It becomes a delivery when the agent used tools and replied.
// - headline: the first sentence of the reply; summary: the last paragraph in running text (the "in plain language");
// - attachments: the SendUserFile files (with their caption) and the links to image/PDF/video/page in the reply, plus the
//   last two screens captured in the request (the images that already come inside the transcript).
// Each transcript is re-read only when it changes (mtime/size). Attachments get opaque ids: the browser never sees paths.
import { createHash } from 'node:crypto';
import { statSync } from 'node:fs';
import { isAbsolute, join, normalize } from 'node:path';
import { tr } from '../../shared/i18n.module';
import type { DeliveryAttachment, DeliveryInfo, RecentSession } from '../../shared/types.type';
import type { TerminalParser } from '../sources/terminal.module';
import { FileTail } from '../sources/tail.module';
import { fileType, pathProblem } from './files.component';
import { cut, headlineOf, linkedFiles, stripMarkdown, summaryOf } from './reply/text.util';
import { parseTurns, type Turn } from './reply/turns.module';

export { headlineOf, linkedFiles, summaryOf } from './reply/text.util';
export { parseTurns } from './reply/turns.module';

/** How much of the end of each transcript is included (the oldest requests of a long session are left out). */
export const TAIL_BYTES = 6 * 1024 * 1024;
/** Maximum number of recent sessions that are read. */
export const MAX_SESSIONS = 30;
/** Maximum number of deliveries that are listed. */
export const MAX_DELIVERIES = 60;
/** Only the last requests of each conversation keep the captured screens (base64): the rest stays out of memory. */
const TURNS_WITH_CAPTURES = 4;
const REQUEST_MAX = 240;
const MIN_TEXT = 30;
/** Where a session's transcript lives and how to parse it. */
export interface SessionSource {
  path: string;
  createParser: () => TerminalParser;
}

/** Callbacks that the delivery index needs from the rest of the server. */
export interface DeliveryIndexOptions {
  sessions: () => Promise<RecentSession[]>;
  resolve: (account: string, sessionId: string) => SessionSource | undefined;
  /** The agent is in the middle of a request (the last request is not a delivery yet). */
  isBusy: (agentId: string) => boolean;
  agentName?: (agentId: string) => string | undefined;
  /** Name and appearance of the session's agent, even after it has left the office. */
  lastSeen?: (account: string, sessionId: string) => { name: string; appearance: NonNullable<DeliveryInfo['appearance']> } | undefined;
}

/** An attachment kept in memory: a captured screen or a file on disk. */
export type StoredAttachment =
  { kind: 'capture'; type: string; data: Buffer; name: string } | { kind: 'file'; path: string; name: string; type: string };

/** A transcript read: the file signature it was read at and its requests. */
interface Parsed {
  mtimeMs: number;
  size: number;
  /** Terminated requests (the last one too, if the file ended after it). */
  turns: Turn[];
  /** The last request of the file (it may still be in progress). */
  last?: Turn;
}

/** Opaque short id of a value (the browser never sees paths). */
const shortId = (value: string) => createHash('sha256').update(value).digest('hex').slice(0, 20);
/** The last segment of a path, with either separator. */
const baseName = (filePath: string) => filePath.split(/[\\/]/).pop() || filePath;

/** Everything the attachments of one delivery are built from. */
interface AttachmentSource {
  id: string;
  turn: Turn;
  text: string;
  project?: string;
}

/** The files to attach, by path, with their caption: the ones sent to the user first, then the ones the reply cites. */
function pathsOf({ turn, text, project }: AttachmentSource): Map<string, string | undefined> {
  const paths = new Map<string, string | undefined>();
  for (const file of turn.files) if (!pathProblem(file.path) && !paths.has(file.path)) paths.set(file.path, file.caption);
  for (const linkedPath of linkedFiles(text, project)) if (!paths.has(linkedPath)) paths.set(linkedPath, undefined);
  return paths;
}

/** The file attachments of a delivery; registers each in `files` under its opaque id. */
function fileAttachments(source: AttachmentSource, files: Map<string, StoredAttachment>): DeliveryAttachment[] {
  const attachments: DeliveryAttachment[] = [];
  for (const [path, caption] of pathsOf(source)) {
    const fileInfo = fileType(path);
    if (!fileInfo) continue;
    const aid = shortId(`${source.id}|${path}`);
    files.set(aid, { kind: 'file', path, name: baseName(path), type: fileInfo.type });
    attachments.push({ id: aid, name: baseName(path), kind: fileInfo.kind, ...(caption ? { caption } : {}) });
  }
  return attachments;
}

/** The captured-screen attachments of a delivery; registers each in `files` under its opaque id. */
function captureAttachments({ id, turn }: AttachmentSource, files: Map<string, StoredAttachment>): DeliveryAttachment[] {
  return turn.captures.map((capture, i) => {
    const aid = shortId(`${id}|capture|${i}`);
    const ext = capture.type.split('/')[1] === 'jpeg' ? 'jpg' : capture.type.split('/')[1];
    const name = `tela-${i + 1}.${ext}`;
    files.set(aid, { kind: 'capture', type: capture.type, data: Buffer.from(capture.data, 'base64'), name });
    return { id: aid, name, kind: 'image', caption: tr('Tela capturada pelo agente'), capture: true };
  });
}

/** Reads the whole end of a transcript (up to 64 reads) as lines. */
function readTailLines(path: string): string[] {
  const tail = new FileTail(path);
  tail.seekTail(TAIL_BYTES);
  const lines: string[] = [];
  for (let i = 0; i < 64; i++) {
    const result = tail.read();
    lines.push(...result.lines);
    if (!result.more) break;
  }
  return lines;
}

/** Keeps the captured screens only in the last requests: the rest stays out of memory. */
function dropOldCaptures(turns: Turn[], hasLast: boolean): void {
  for (const turn of turns.slice(0, Math.max(0, turns.length - (hasLast ? TURNS_WITH_CAPTURES - 1 : TURNS_WITH_CAPTURES))))
    turn.captures = [];
}

/** Whether the turn counts as a delivery: tools were used, the reply has substance and it ended the turn. */
function isDeliverable(turn: Turn, text: string): boolean {
  if (!turn.tools || text.length < MIN_TEXT) return false;
  return !turn.marksStop || turn.ended;
}

/** The optional fields of a delivery that come from its session: provider, agent, name, appearance and project. */
function sessionFields(
  session: RecentSession,
  agentName: string | undefined,
  appearance: DeliveryInfo['appearance'],
): Pick<DeliveryInfo, 'sessionId'> & Partial<DeliveryInfo> {
  const provider = session.provider;
  return {
    ...(provider && provider !== 'claude' ? { provider } : {}),
    sessionId: session.sessionId,
    ...(session.agentId ? { agentId: session.agentId } : {}),
    ...(agentName || session.title ? { agentName: agentName ?? session.title } : {}),
    ...(appearance ? { appearance } : {}),
    ...(session.project ? { project: session.project } : {}),
  };
}

/** Keeps the deliveries of the recent sessions, re-reading each transcript only when it changes. */
export class DeliveryIndex {
  private readonly cache = new Map<string, Parsed>();
  private files = new Map<string, StoredAttachment>();

  constructor(private readonly opts: DeliveryIndexOptions) {}

  /** Attachment by its opaque id (only those of the deliveries in the last listing). */
  attachment(id: string): StoredAttachment | undefined {
    return this.files.get(id);
  }

  async list(): Promise<DeliveryInfo[]> {
    const sessions = (await this.opts.sessions()).slice(0, MAX_SESSIONS);
    const out: DeliveryInfo[] = [];
    const files = new Map<string, StoredAttachment>();
    const seen = new Set<string>();
    for (const session of sessions) out.push(...this.deliveriesOf(session, seen, files));
    for (const path of this.cache.keys()) if (!seen.has(path)) this.cache.delete(path);
    this.files = files;
    return out.sort((first, second) => second.finishedAt - first.finishedAt).slice(0, MAX_DELIVERIES);
  }

  /** The deliveries of one session; marks its transcript as seen and registers the attachments in `files`. */
  private deliveriesOf(session: RecentSession, seen: Set<string>, files: Map<string, StoredAttachment>): DeliveryInfo[] {
    const src = this.opts.resolve(session.account, session.sessionId);
    if (!src) return [];
    seen.add(src.path);
    const parsed = this.read(src);
    if (!parsed) return [];
    const busy = !!session.agentId && this.opts.isBusy(session.agentId);
    const turns = parsed.last && !busy ? [...parsed.turns, parsed.last] : parsed.turns;
    const out: DeliveryInfo[] = [];
    for (const turn of turns) {
      const delivery = this.toDelivery(session, turn, files);
      if (delivery) out.push(delivery);
    }
    return out;
  }

  private read(src: SessionSource): Parsed | undefined {
    let stat: { mtimeMs: number; size: number };
    try {
      stat = statSync(src.path);
    } catch {
      return undefined;
    }
    const cached = this.cache.get(src.path);
    if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) return cached;
    try {
      const { turns, last } = parseTurns(readTailLines(src.path), src.createParser());
      dropOldCaptures(turns, !!last);
      const parsed: Parsed = { mtimeMs: stat.mtimeMs, size: stat.size, turns, last };
      this.cache.set(src.path, parsed);
      return parsed;
    } catch {
      return undefined;
    }
  }

  private toDelivery(session: RecentSession, turn: Turn, files: Map<string, StoredAttachment>): DeliveryInfo | undefined {
    const text = turn.text.trim();
    if (!isDeliverable(turn, text)) return undefined;
    const id = `${session.account}:${session.sessionId}:${turn.start.id}`;
    const source: AttachmentSource = { id, turn, text, project: session.project };
    const attachments = [...fileAttachments(source, files), ...captureAttachments(source, files)];
    const headline = headlineOf(text);
    const summary = summaryOf(text, headline);
    const seen = this.opts.lastSeen?.(session.account, session.sessionId);
    const agentName = (session.agentId ? this.opts.agentName?.(session.agentId) : undefined) ?? seen?.name;
    return {
      id,
      account: session.account,
      ...sessionFields(session, agentName, seen?.appearance),
      request: cut(stripMarkdown(turn.start.text), REQUEST_MAX),
      headline,
      ...(summary ? { summary } : {}),
      text: text.slice(0, 40_000),
      startedAt: turn.start.at,
      finishedAt: turn.textAt,
      tools: turn.tools,
      edited: turn.edited.size,
      attachments,
    };
  }
}
