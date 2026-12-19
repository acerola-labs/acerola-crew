// File changes of the Codex rollout: the files of an apply_patch patch and the FileChange payload.
import { rec, str, type Rec } from '../util.util';

/** Files touched by an apply_patch patch ("*** Add File: x", "*** Update File: y", "*** Delete File: z"). */
export function patchFiles(patch: string): Array<{ path: string; kind: 'add' | 'update' | 'delete' }> {
  const out: Array<{ path: string; kind: 'add' | 'update' | 'delete' }> = [];
  for (const match of patch.slice(0, 200_000).matchAll(/^\*\*\* (Add|Update|Delete) File: (.+)$/gm)) {
    out.push({ path: match[2].trim(), kind: match[1].toLowerCase() as 'add' | 'update' | 'delete' });
  }
  return out;
}

/** One file change from a FileChange: the map {path: {type, content | unified_diff}} or the list {path, kind, diff}. */
export interface FileChangeEntry {
  path: string;
  kind: 'add' | 'update' | 'delete';
  /** Unified diff (update) or the content (add/delete). */
  text: string;
  movePath?: string;
}

function changeKind(value: unknown): FileChangeEntry['kind'] {
  const kind = typeof value === 'string' ? value : str(rec(value)?.type);
  return kind === 'add' || kind === 'delete' ? kind : 'update';
}

/** The file change of one path, or undefined when the path is empty. */
function fileChange(path: unknown, change: Rec): FileChangeEntry | undefined {
  const filePath = str(path);
  if (!filePath) return undefined;
  const kind = changeKind(change.type ?? change.kind);
  const text = str(change.unified_diff) ?? str(change.diff) ?? str(change.content) ?? '';
  const entry: FileChangeEntry = { path: filePath, kind, text };
  const move = str(change.move_path) ?? str(rec(change.kind)?.move_path);
  if (move) entry.movePath = move;
  return entry;
}

/** The [path, change] pairs of the raw payload: a list of {path, ...} or a map keyed by path. */
function changePairs(raw: unknown): Array<[unknown, Rec]> {
  if (Array.isArray(raw)) return raw.map((item) => [rec(item)?.path, rec(item) ?? {}]);
  const map = rec(raw);
  return map ? Object.entries(map).map(([path, change]) => [path, rec(change) ?? {}]) : [];
}

/** Turns the raw FileChange payload (a map keyed by path, or a list) into a list of file changes. */
export function fileChanges(raw: unknown): FileChangeEntry[] {
  return changePairs(raw)
    .map(([path, change]) => fileChange(path, change))
    .filter((entry): entry is FileChangeEntry => !!entry);
}
