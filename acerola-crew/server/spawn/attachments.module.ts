// Attachments of the "New agent" (images and files the phone sends with the request). The Claude app's link carries only
// text, so the files are written on the app's computer, in ~/.crew/attachments/<date>-<id>/, and the request gets the list
// of paths for the agent to read. Whoever opens the link writes: the server in Node mode, the host helper
// (scripts/codex-bridge.ts) in Docker. The files arrive as base64 JSON (the guard requires JSON in every POST: CSRF).
// Plain Node and no dependencies: it is also imported by the host helper (via tsx).
import { randomUUID } from 'node:crypto';
import { chmodSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { tr } from '../../shared/i18n.module';

/** Largest attachment accepted, in bytes (15 MB). */
export const ATTACHMENT_MAX_BYTES = 15 * 1024 * 1024;
/** Largest number of attachments one spawn request may use. */
export const ATTACHMENTS_PER_SPAWN = 8;
/** Attachments per message sent through the office message box. */
export const ATTACHMENTS_PER_MESSAGE = 5;
/** Attachment folders older than this are deleted when new attachments of a message arrive. */
export const ATTACHMENTS_KEEP_MS = 7 * 24 * 60 * 60_000;
/** Body of POST /api/spawn/attachments: the file in base64 (4/3) plus some slack for the JSON. */
export const ATTACHMENT_BODY_MAX = Math.ceil((ATTACHMENT_MAX_BYTES * 4) / 3) + 64 * 1024;
/** Sent attachments not yet used expire; the total kept in memory has a ceiling. */
export const ATTACHMENT_TTL_MS = 30 * 60_000;
/** Ceiling for attachment memory: those waiting for the request and those already taken by requests not yet opened (`held`). */
export const STORE_MAX_BYTES = 120 * 1024 * 1024;
const NAME_MAX = 120;

/** An attachment received from the browser: its name, MIME type and raw bytes. */
export interface Attachment {
  name: string;
  type: string;
  data: Buffer;
}

/** Safe name to write: only the last part, without control characters or separators, not starting with a dot. */
export function safeFileName(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? '';
  let name = base
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s]+/, '');
  if (!name) name = 'arquivo';
  if (name.length > NAME_MAX) {
    const dot = name.lastIndexOf('.');
    const ext = dot > 0 && name.length - dot <= 12 ? name.slice(dot) : '';
    name = name.slice(0, NAME_MAX - ext.length) + ext;
  }
  return name;
}

/** The MIME type when it is well formed; otherwise the generic binary type. */
function mimeTypeOf(value: unknown): string {
  return typeof value === 'string' && /^[\w.+-]+\/[\w.+-]+$/.test(value) ? value : 'application/octet-stream';
}

/** Checks the body of POST /api/spawn/attachments: {name, type?, data (base64)}. */
export function parseAttachment(raw: unknown): Attachment | { error: string } {
  const record = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const name = typeof record.name === 'string' ? safeFileName(record.name) : 'arquivo';
  const type = mimeTypeOf(record.type);
  if (typeof record.data !== 'string' || !record.data) return { error: tr('arquivo vazio') };
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(record.data)) return { error: tr('arquivo ilegível (base64)') };
  const data = Buffer.from(record.data, 'base64');
  if (!data.length) return { error: tr('arquivo vazio') };
  if (data.length > ATTACHMENT_MAX_BYTES) return { error: tr('o arquivo passa de {0} MB', [ATTACHMENT_MAX_BYTES / 1024 / 1024]) };
  return { name, type, data };
}

/** Sent attachments, waiting for the new agent's request (in memory; the id goes back to the browser). */
export class AttachmentStore {
  private readonly items = new Map<string, Attachment & { at: number }>();
  /** Bytes taken by take() and still in memory (request in the queue); whoever took them returns them with release(). */
  private held = 0;

  constructor(
    private readonly now: () => number = Date.now,
    private readonly newId: () => string = randomUUID,
    private readonly maxBytes: number = STORE_MAX_BYTES,
  ) {}

  put(attachment: Attachment): { id: string } | { error: string } {
    this.prune();
    let total = attachment.data.length + this.held;
    for (const item of this.items.values()) total += item.data.length;
    if (total > this.maxBytes) return { error: tr('anexos demais esperando: envie o pedido ou tente de novo daqui a pouco') };
    const id = this.newId();
    this.items.set(id, { ...attachment, at: this.now() });
    return { id };
  }

  /** Takes the attachments out of the store (each one serves only one request). Unknown or expired ids = error. */
  take(ids: unknown): Attachment[] | { error: string } {
    this.prune();
    if (ids === undefined) return [];
    if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string')) return { error: tr('anexos inválidos') };
    if (ids.length > ATTACHMENTS_PER_SPAWN) return { error: tr('no máximo {0} anexos por pedido', [ATTACHMENTS_PER_SPAWN]) };
    const out: Attachment[] = [];
    for (const id of ids as string[]) {
      const item = this.items.get(id);
      if (!item) return { error: tr('um anexo expirou: anexe de novo') };
      out.push({ name: item.name, type: item.type, data: item.data });
    }
    for (const id of ids as string[]) this.items.delete(id);
    this.held += out.reduce((sum, file) => sum + file.data.length, 0);
    return out;
  }

  /** The attachments taken by take() left memory (written, delivered to the helper or discarded). */
  release(bytes: number): void {
    this.held = Math.max(0, this.held - bytes);
  }

  private prune(): void {
    const now = this.now();
    for (const [id, item] of this.items) if (now - item.at > ATTACHMENT_TTL_MS) this.items.delete(id);
  }
}

/** Folder where attachments are written: CREW_ATTACHMENTS_DIR, or ~/.crew/attachments. */
export function attachmentsRoot(env: NodeJS.ProcessEnv = process.env): string {
  return env.CREW_ATTACHMENTS_DIR?.trim() || join(env.HOME || homedir(), '.crew', 'attachments');
}

function stamp(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

/** Writes the attachments into a new folder (700; files 600), with unique names. Returns the paths, in order. */
export function writeAttachments(root: string, spawnId: string, files: readonly Attachment[], date = new Date()): string[] {
  if (!files.length) return [];
  const dir = join(root, `${stamp(date)}-${spawnId.replace(/[^\w-]/g, '').slice(0, 8) || 'pedido'}`);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
  const used = new Set<string>();
  return files.map((file) => {
    let name = safeFileName(file.name);
    if (used.has(name.toLowerCase())) {
      const dot = name.lastIndexOf('.');
      const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
      let suffix = 2;
      while (used.has(`${stem}-${suffix}${ext}`.toLowerCase())) suffix++;
      name = `${stem}-${suffix}${ext}`;
    }
    used.add(name.toLowerCase());
    const filePath = join(dir, name);
    writeFileSync(filePath, file.data, { mode: 0o600, flag: 'wx' });
    return filePath;
  });
}

/** The request with the list of attachments at the end (the agent reads the files by their paths). */
export function promptWithAttachments(prompt: string, paths: readonly string[]): string {
  if (!paths.length) return prompt;
  const list = paths.map((filePath) => `- ${filePath}`).join('\n');
  const head =
    paths.length === 1 ? tr('Anexo enviado pelo Crew (leia antes de começar):') : tr('Anexos enviados pelo Crew (leia antes de começar):');
  return `${prompt.trim() ? `${prompt.trimEnd()}\n\n` : ''}${head}\n${list}`;
}

/** The office message box text with the list of attachments at the end (the agent reads the files by their paths). */
export function messageWithAttachments(text: string, paths: readonly string[]): string {
  if (!paths.length) return text;
  const list = paths.map((filePath) => `- ${filePath}`).join('\n');
  const head = paths.length === 1 ? tr('Anexo enviado pelo Crew:') : tr('Anexos enviados pelo Crew:');
  return `${text.trim() ? `${text.trimEnd()}\n\n` : ''}${head}\n${list}`;
}

/** Name of the folders that writeAttachments creates: only those are deleted. */
const ATTACHMENT_DIR = /^\d{8}-\d{6}-[\w-]{1,8}$/;

/**
 * Deletes the attachment folders (the ones created by writeAttachments, by name) that have not changed for more than `keepMs`.
 * Nothing outside `root`, nothing with another name. Returns how many it deleted. Never throws.
 */
export function pruneAttachments(root: string, now = Date.now(), keepMs = ATTACHMENTS_KEEP_MS): number {
  let removed = 0;
  let names: string[];
  try {
    names = readdirSync(root);
  } catch {
    return 0;
  }
  for (const name of names) {
    if (!ATTACHMENT_DIR.test(name)) continue;
    const dir = join(root, name);
    try {
      const stat = statSync(dir);
      if (!stat.isDirectory() || now - stat.mtimeMs < keepMs) continue;
      rmSync(dir, { recursive: true, force: true });
      removed++;
    } catch {
      // something in the way: it stays for the next run
    }
  }
  return removed;
}
