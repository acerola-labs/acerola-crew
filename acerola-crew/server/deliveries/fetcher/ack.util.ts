// Reading what the host helper sends back (POST /api/host/files/ack): one result per request, validated before it is trusted.
import { tr } from '../../../shared/i18n.module';
import { DELIVERY_FILE_MAX_BYTES } from '../files.component';
import { looksSecret, PROJECT_FILES_MAX } from '../project-files.module';
import type { FetchResult, ListResult, WriteResult } from './types.type';

/** One result of the helper: the id of its request and what it found, with the fields still untyped. */
export type AckEntry = Record<string, unknown>;

/** Longest path accepted in a list or in the paths of written attachments. */
const LIST_PATH_MAX = 1_024;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

/** The results of an ack body ({results: [...]}); anything that is not an object counts as an empty result. */
export function ackEntries(raw: unknown): AckEntry[] {
  const results = raw && typeof raw === 'object' ? (raw as { results?: unknown }).results : undefined;
  if (!Array.isArray(results)) return [];
  return results.map((entry) => (entry && typeof entry === 'object' ? (entry as AckEntry) : {}));
}

/** The error text the helper sent (cut to 200 characters), or the fallback. */
function errorText(entry: AckEntry, fallback: string): string {
  return typeof entry.error === 'string' && entry.error ? entry.error.slice(0, 200) : fallback;
}

/** A path of a project list: relative, short, with no NUL and that does not look like a secret. */
function isListablePath(file: unknown): file is string {
  return (
    typeof file === 'string' &&
    !!file &&
    file.length <= LIST_PATH_MAX &&
    !file.startsWith('/') &&
    !file.includes('\0') &&
    !looksSecret(file)
  );
}

/** A path of a written attachment: absolute, short, with no NUL. */
function isWrittenPath(file: unknown): file is string {
  return typeof file === 'string' && file.startsWith('/') && file.length <= LIST_PATH_MAX && !file.includes('\0');
}

/** The answer to a list request. The helper already filtered; here, again, only what has the shape of a relative path and does not look like a secret. */
export function listResultOf(entry: AckEntry): ListResult {
  if (entry.ok !== true || !Array.isArray(entry.files))
    return { error: errorText(entry, tr('o computador não listou a pasta')), status: 404 };
  const all = entry.files.filter(isListablePath);
  return { files: all.slice(0, PROJECT_FILES_MAX), truncated: entry.truncated === true || all.length > PROJECT_FILES_MAX };
}

/** The answer to a write request: the saved paths, when there is one for each of the `expected` attachments. */
export function writeResultOf(entry: AckEntry, expected: number): WriteResult {
  const paths = entry.ok === true && Array.isArray(entry.paths) ? entry.paths.filter(isWrittenPath) : [];
  if (paths.length && paths.length === expected) return paths;
  return { error: errorText(entry, tr('o computador não gravou os anexos')) };
}

/** The answer to a file request: the bytes (base64, within the size limit), or the error. */
export function fetchResultOf(entry: AckEntry): FetchResult {
  if (entry.ok === true && typeof entry.data === 'string' && BASE64.test(entry.data)) {
    const data = Buffer.from(entry.data, 'base64');
    if (data.length <= DELIVERY_FILE_MAX_BYTES) return { data };
  }
  return { error: errorText(entry, tr('o computador não leu o arquivo')), status: 404 };
}
