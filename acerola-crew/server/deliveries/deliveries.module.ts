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
import type { DeliveryAttachment, DeliveryInfo, Provider, RecentSession, TerminalEntry } from '../../shared/types.type';
import type { TerminalParser } from '../sources/terminal.module';
import { FileTail } from '../sources/tail.module';
import { fileType, pathProblem } from './files.component';

/** How much of the end of each transcript is included (the oldest requests of a long session are left out). */
export const TAIL_BYTES = 6 * 1024 * 1024;
/** Maximum number of recent sessions that are read. */
export const MAX_SESSIONS = 30;
/** Maximum number of deliveries that are listed. */
export const MAX_DELIVERIES = 60;
const CAPTURES_PER_DELIVERY = 2;
/** Only the last requests of each conversation keep the captured screens (base64): the rest stays out of memory. */
const TURNS_WITH_CAPTURES = 4;
const HEADLINE_MAX = 180;
const SUMMARY_MAX = 600;
const REQUEST_MAX = 240;
const MIN_TEXT = 30;
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'apply_patch']);
/** File paths to view that are cited in the reply: in markdown links or loose. */
const LINK_RE = /\]\(\s*<?([^)\s>]+?\.(?:png|jpe?g|gif|webp|svg|pdf|mp4|mov|webm|html?))(?::\d+)?>?\s*\)/gi;
const BARE_RE =
  /(?:^|[\s(`"'])((?:\/|[A-Za-z]:[\\/])[^\s`"'()<>]+?\.(?:png|jpe?g|gif|webp|svg|pdf|mp4|mov|webm|html?))(?=$|[\s`"'),.;:!?])/gim;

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

interface Turn {
  start: TerminalEntry & { kind: 'user' };
  tools: number;
  edited: Set<string>;
  text: string;
  textAt: number;
  files: Array<{ path: string; caption?: string }>;
  captures: Array<{ type: string; data: string }>;
  /** The transcript marks the stop reason (Claude Code): only the text that ended the turn (end_turn) counts as a delivery. */
  marksStop: boolean;
  ended: boolean;
}

interface Parsed {
  mtimeMs: number;
  size: number;
  /** Terminated requests (the last one too, if the file ended after it). */
  turns: Turn[];
  /** The last request of the file (it may still be in progress). */
  last?: Turn;
}

type Rec = Record<string, unknown>;
const rec = (value: unknown): Rec | undefined => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Rec) : undefined);

function stripMarkdown(text: string): string {
  return text
    .replace(/`{3}[\s\S]*?`{3}/g, ' ')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|\s)[*_](\S[^*_]*?)[*_](?=\s|$|[.,;:!?])/g, '$1$2')
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+[.)])\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = text.slice(0, max - 1);
  const lastSpace = head.lastIndexOf(' ');
  return `${(lastSpace > max * 0.6 ? head.slice(0, lastSpace) : head).replace(/[\s,;:.-]+$/, '')}…`;
}

function paragraphs(text: string): string[] {
  return text
    .replace(/`{3}[\s\S]*?`{3}/g, '\n\n')
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);
}

const isProse = (paragraph: string) => !/^(\||#|>|[-*+]\s|\d+[.)]\s|`{3})/.test(paragraph) && !/^[A-Z_ ]+:\s/.test(paragraph);

/** First sentence of the reply (the headline), without markdown. */
export function headlineOf(text: string): string {
  const first = paragraphs(text).find(isProse) ?? paragraphs(text)[0] ?? '';
  const plain = stripMarkdown(first);
  const match = /^(.+?[.!?])(\s|$)/.exec(plain);
  return cut(match ? match[1] : plain, HEADLINE_MAX);
}

/** Last running-text paragraph (the plain-language summary), if it is different from the headline. */
export function summaryOf(text: string, headline: string): string | undefined {
  const paras = paragraphs(text).filter(isProse);
  const last = paras[paras.length - 1];
  if (!last || paras.length < 2) return undefined;
  const plain = stripMarkdown(last);
  if (plain.length < 60 || plain.startsWith(headline.replace(/…$/, ''))) return undefined;
  return cut(plain, SUMMARY_MAX);
}

/** File paths to view that are cited in the reply (absolute, or relative to the project folder). */
export function linkedFiles(text: string, project?: string): string[] {
  const out = new Set<string>();
  const add = (raw: string) => {
    let filePath = raw.trim();
    try {
      filePath = decodeURIComponent(filePath);
    } catch {
      // keeps it as it came
    }
    if (filePath.startsWith('file://')) filePath = filePath.slice(7).replace(/^\/([A-Za-z]:)/, '$1');
    // URL scheme (http:, mailto:...); a single letter is a Windows drive (C:\...), not a scheme.
    if (/^[a-z][a-z0-9+.-]+:/i.test(filePath)) return;
    if (!isAbsolute(filePath)) {
      if (!project) return;
      filePath = join(project, filePath);
    }
    filePath = normalize(filePath);
    if (!pathProblem(filePath)) out.add(filePath);
  };
  for (const match of text.matchAll(LINK_RE)) add(match[1]);
  for (const match of text.matchAll(BARE_RE)) add(match[1]);
  return [...out];
}

function newTurn(start: TerminalEntry & { kind: 'user' }): Turn {
  return { start, tools: 0, edited: new Set(), text: '', textAt: start.at, files: [], captures: [], marksStop: false, ended: false };
}

/** Images inside tool results (screen captures), in order. */
function capturesIn(line: string): Array<{ type: string; data: string }> {
  if (!line.includes('"image"')) return [];
  let parsed: Rec | undefined;
  try {
    parsed = rec(JSON.parse(line));
  } catch {
    return [];
  }
  const content = rec(parsed?.message)?.content;
  if (parsed?.type !== 'user' || !Array.isArray(content)) return [];
  const out: Array<{ type: string; data: string }> = [];
  const take = (block: unknown) => {
    const src = rec(rec(block)?.source);
    if (
      rec(block)?.type === 'image' &&
      src?.type === 'base64' &&
      typeof src.data === 'string' &&
      typeof src.media_type === 'string' &&
      /^image\/(png|jpeg|webp|gif)$/.test(src.media_type)
    ) {
      out.push({ type: src.media_type, data: src.data });
    }
  };
  for (const block of content) {
    if (rec(block)?.type === 'tool_result' && Array.isArray(rec(block)?.content)) (rec(block)!.content as unknown[]).forEach(take);
  }
  return out;
}

/** Files sent with SendUserFile (path and caption). */
function sentFilesIn(line: string): Array<{ path: string; caption?: string }> {
  if (!line.includes('"SendUserFile"')) return [];
  let parsed: Rec | undefined;
  try {
    parsed = rec(JSON.parse(line));
  } catch {
    return [];
  }
  const content = rec(parsed?.message)?.content;
  if (parsed?.type !== 'assistant' || !Array.isArray(content)) return [];
  const out: Array<{ path: string; caption?: string }> = [];
  for (const block of content) {
    const record = rec(block);
    if (record?.type !== 'tool_use' || record.name !== 'SendUserFile') continue;
    const input = rec(record.input);
    const caption = typeof input?.caption === 'string' && input.caption.trim() ? input.caption.trim() : undefined;
    for (const file of Array.isArray(input?.files) ? input.files : []) if (typeof file === 'string') out.push({ path: file, caption });
  }
  return out;
}

/** Stop reason of a Claude Code reply line ('end_turn', 'tool_use'...), if any. */
function stopReasonOf(line: string): string | null | undefined {
  if (!line.includes('"stop_reason"')) return undefined;
  const match = /"stop_reason"\s*:\s*(null|"([a-z_]+)")/.exec(line);
  return match ? (match[2] ?? null) : undefined;
}

/** Reads the end of a transcript and separates the requests. */
export function parseTurns(lines: Iterable<string>, parser: TerminalParser): { turns: Turn[]; last?: Turn } {
  const turns: Turn[] = [];
  let cur: Turn | undefined;
  for (const line of lines) {
    for (const entry of parser.push(line)) {
      if (entry.kind === 'user') {
        if (cur) turns.push(cur);
        cur = newTurn(entry);
      } else if (!cur) continue;
      else if (entry.kind === 'assistant') {
        cur.text = entry.text;
        cur.textAt = entry.at;
        const stop = stopReasonOf(line);
        if (stop !== undefined && stop !== null) {
          cur.marksStop = true;
          cur.ended = stop === 'end_turn';
        }
      } else if (entry.kind === 'tool') {
        cur.tools++;
        if (EDIT_TOOLS.has(entry.tool)) cur.edited.add(entry.title);
      }
    }
    if (!cur) continue;
    cur.files.push(...sentFilesIn(line));
    const caps = capturesIn(line);
    if (caps.length) cur.captures = [...cur.captures, ...caps].slice(-CAPTURES_PER_DELIVERY);
  }
  return { turns, last: cur };
}

const shortId = (value: string) => createHash('sha256').update(value).digest('hex').slice(0, 20);
const baseName = (filePath: string) => filePath.split(/[\\/]/).pop() || filePath;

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
    for (const session of sessions) {
      const src = this.opts.resolve(session.account, session.sessionId);
      if (!src) continue;
      seen.add(src.path);
      const parsed = this.read(src);
      if (!parsed) continue;
      const busy = !!session.agentId && this.opts.isBusy(session.agentId);
      const turns = parsed.last && !busy ? [...parsed.turns, parsed.last] : parsed.turns;
      for (const turn of turns) {
        const delivery = this.toDelivery(session, turn, files);
        if (delivery) out.push(delivery);
      }
    }
    for (const path of this.cache.keys()) if (!seen.has(path)) this.cache.delete(path);
    this.files = files;
    return out.sort((first, second) => second.finishedAt - first.finishedAt).slice(0, MAX_DELIVERIES);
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
    const tail = new FileTail(src.path);
    try {
      tail.seekTail(TAIL_BYTES);
      const lines: string[] = [];
      for (let i = 0; i < 64; i++) {
        const result = tail.read();
        lines.push(...result.lines);
        if (!result.more) break;
      }
      const { turns, last } = parseTurns(lines, src.createParser());
      for (const turn of turns.slice(0, Math.max(0, turns.length - (last ? TURNS_WITH_CAPTURES - 1 : TURNS_WITH_CAPTURES))))
        turn.captures = [];
      const parsed: Parsed = { mtimeMs: stat.mtimeMs, size: stat.size, turns, last };
      this.cache.set(src.path, parsed);
      return parsed;
    } catch {
      return undefined;
    }
  }

  private toDelivery(session: RecentSession, turn: Turn, files: Map<string, StoredAttachment>): DeliveryInfo | undefined {
    const text = turn.text.trim();
    if (!turn.tools || text.length < MIN_TEXT || (turn.marksStop && !turn.ended)) return undefined;
    const id = `${session.account}:${session.sessionId}:${turn.start.id}`;
    const attachments: DeliveryAttachment[] = [];
    const paths = new Map<string, string | undefined>();
    for (const file of turn.files) if (!pathProblem(file.path) && !paths.has(file.path)) paths.set(file.path, file.caption);
    for (const linkedPath of linkedFiles(text, session.project)) if (!paths.has(linkedPath)) paths.set(linkedPath, undefined);
    for (const [path, caption] of paths) {
      const fileInfo = fileType(path);
      if (!fileInfo) continue;
      const aid = shortId(`${id}|${path}`);
      files.set(aid, { kind: 'file', path, name: baseName(path), type: fileInfo.type });
      attachments.push({ id: aid, name: baseName(path), kind: fileInfo.kind, ...(caption ? { caption } : {}) });
    }
    turn.captures.forEach((capture, i) => {
      const aid = shortId(`${id}|capture|${i}`);
      const ext = capture.type.split('/')[1] === 'jpeg' ? 'jpg' : capture.type.split('/')[1];
      const name = `tela-${i + 1}.${ext}`;
      files.set(aid, { kind: 'capture', type: capture.type, data: Buffer.from(capture.data, 'base64'), name });
      attachments.push({ id: aid, name, kind: 'image', caption: tr('Tela capturada pelo agente'), capture: true });
    });
    const headline = headlineOf(text);
    const summary = summaryOf(text, headline);
    const seen = this.opts.lastSeen?.(session.account, session.sessionId);
    const agentName = (session.agentId ? this.opts.agentName?.(session.agentId) : undefined) ?? seen?.name;
    const appearance = seen?.appearance;
    const provider: Provider | undefined = session.provider;
    return {
      id,
      account: session.account,
      ...(provider && provider !== 'claude' ? { provider } : {}),
      sessionId: session.sessionId,
      ...(session.agentId ? { agentId: session.agentId } : {}),
      ...(agentName || session.title ? { agentName: agentName ?? session.title } : {}),
      ...(appearance ? { appearance } : {}),
      ...(session.project ? { project: session.project } : {}),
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
