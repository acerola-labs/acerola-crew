// Files of the deliveries: what can be shown in the office. Only files that the agent itself delivered (the server only asks
// for paths that are in a delivery) and, even so, only viewable types (image, PDF, video, page, text) and never something
// that looks like a secret (.ssh, .env, keys, credentials...). Whoever reads is the server (Node mode, or a folder mounted in
// Docker) or the host helper (scripts/codex-bridge.ts), which checks everything again before reading.
// Plain Node with no dependencies: it is also imported by the host helper (via tsx).
import { existsSync, realpathSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import type { DeliveryAttachmentKind } from '../../shared/types.type';
import { tr } from '../../shared/i18n.module';

/** Largest file the office will show (bigger ones are refused). */
export const DELIVERY_FILE_MAX_BYTES = 25 * 1024 * 1024;

const TYPES: Readonly<Record<string, { kind: DeliveryAttachmentKind; type: string }>> = {
  png: { kind: 'image', type: 'image/png' },
  jpg: { kind: 'image', type: 'image/jpeg' },
  jpeg: { kind: 'image', type: 'image/jpeg' },
  gif: { kind: 'image', type: 'image/gif' },
  webp: { kind: 'image', type: 'image/webp' },
  svg: { kind: 'image', type: 'image/svg+xml' },
  pdf: { kind: 'pdf', type: 'application/pdf' },
  mp4: { kind: 'video', type: 'video/mp4' },
  mov: { kind: 'video', type: 'video/quicktime' },
  webm: { kind: 'video', type: 'video/webm' },
  html: { kind: 'page', type: 'text/html; charset=utf-8' },
  htm: { kind: 'page', type: 'text/html; charset=utf-8' },
  md: { kind: 'text', type: 'text/plain; charset=utf-8' },
  txt: { kind: 'text', type: 'text/plain; charset=utf-8' },
  csv: { kind: 'text', type: 'text/plain; charset=utf-8' },
  log: { kind: 'text', type: 'text/plain; charset=utf-8' },
  xlsx: { kind: 'file', type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
  docx: { kind: 'file', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
  pptx: { kind: 'file', type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' },
  zip: { kind: 'file', type: 'application/zip' },
};

/** Folders and names that never come out, even if an agent "delivers" them (text injected into a transcript, for example). */
const SECRET_DIRS =
  /(^|[\\/])(\.ssh|\.gnupg|\.aws|\.azure|\.kube|\.docker|\.password-store|\.config[\\/]gh|\.config[\\/]gcloud|Keychains|\.crew[\\/]remote-tls)([\\/]|$)/i;
const SECRET_NAMES =
  /(^|[\\/])(\.env[^\\/]*|id_[a-z0-9]+|[^\\/]*\.(pem|key|p12|pfx|keystore|jks|kdbx)|[^\\/]*(secret|credential|password|senha|token)[^\\/]*)$/i;

/** The lowercase extension of a file path, without the dot (empty if there is none). */
export function extensionOf(path: string): string {
  const base = path.split(/[\\/]/).pop() ?? '';
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
}

/** Viewing type and Content-Type, or undefined if the extension is not viewable. */
export function fileType(path: string): { kind: DeliveryAttachmentKind; type: string } | undefined {
  return TYPES[extensionOf(path)];
}

/** Reason for NOT showing the path (judging only by the text), or undefined. */
export function pathProblem(path: string): string | undefined {
  if (!path || path.includes('\0') || !isAbsolute(path) || /(^|[\\/])\.\.([\\/]|$)/.test(path)) return tr('caminho inválido');
  if (!fileType(path)) return tr('tipo de arquivo que não se mostra aqui');
  if (SECRET_DIRS.test(path) || SECRET_NAMES.test(path)) return tr('arquivo protegido');
  return undefined;
}

/** Checks on disk (links resolved, size, regular file). Returns the real path or the reason. */
export function checkFile(
  path: string,
  disk: { realpath(filePath: string): string; stat(filePath: string): { isFile(): boolean; size: number } } = {
    realpath: realpathSync,
    stat: statSync,
  },
): { path: string; size: number } | { error: string } {
  const bad = pathProblem(path);
  if (bad) return { error: bad };
  let real: string;
  let stats: { isFile(): boolean; size: number };
  try {
    real = disk.realpath(path);
    stats = disk.stat(real);
  } catch {
    return { error: tr('arquivo não encontrado') };
  }
  const realBad = pathProblem(real);
  if (realBad) return { error: realBad };
  if (!stats.isFile()) return { error: tr('não é um arquivo') };
  if (stats.size > DELIVERY_FILE_MAX_BYTES) return { error: tr('arquivo grande demais para ver aqui') };
  return { path: real, size: stats.size };
}

/** Temporary folders where the agents keep drafts and screenshots (the system one and the usual ones on macOS and Linux). */
export function tempRoots(): string[] {
  const out = new Set<string>(['/tmp', '/private/tmp', '/var/folders', '/private/var/folders']);
  try {
    out.add(realpathSync(tmpdir()));
  } catch {
    out.add(tmpdir());
  }
  return [...out];
}

/**
 * The file (real path) is in a folder the host helper can read: a project folder that some Claude Code account knows (it, or
 * one above it, has <account>/projects/<encoded folder>) or one of the `roots` (temporary folders, Crew attachments). Thus a
 * request coming from the container does not reach the rest of the computer.
 */
export function insideKnownFolder(
  path: string,
  opts: { accountDirs: readonly string[]; roots: readonly string[]; exists?: (filePath: string) => boolean },
): boolean {
  // On Windows the file system does not distinguish uppercase from lowercase: C:\Temp and c:\temp are the same folder.
  const fold = (text: string): string => (process.platform === 'win32' ? text.toLowerCase() : text);
  const target = fold(path);
  const inRoot = (folder: string): boolean => {
    const root = fold(folder.replace(/[\\/]+$/, ''));
    return target.startsWith(`${root}/`) || target.startsWith(`${root}\\`);
  };
  if (opts.roots.some((folder) => folder && inRoot(folder))) return true;
  const exists = opts.exists ?? existsSync;
  // Same encoding as sources/watcher.ts (encodeCwd): every non-alphanumeric character becomes "-".
  for (let dir = dirname(path); dir.split(/[\\/]/).filter(Boolean).length >= 2; dir = dirname(dir)) {
    const encoded = dir.replace(/[^a-zA-Z0-9]/g, '-');
    if (opts.accountDirs.some((acc) => exists(join(acc, 'projects', encoded)))) return true;
  }
  return false;
}
