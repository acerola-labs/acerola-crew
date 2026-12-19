// Rooms of the office: identity (normalized cwd), display name and position (slot) in the building.

/**
 * Normalized cwd (the room id), the same for Claude Code and Codex in the same folder:
 * - without the Windows extended-length prefix (`\\?\C:\x` → `C:\x`; `\\?\UNC\srv\x` → `\\srv\x`);
 * - URI `file:///C:/x` → `C:\x` and `file:///home/x` → `/home/x`, with `%xx` decoded;
 * - the drive letter in uppercase (`c:\x` → `C:\x`);
 * - without repeated `/` slashes or a trailing `/` slash.
 * Backslashes and the uppercase letters of the rest of the path do not change: Claude writes `D:\Projetos\x`, so the ids of
 * the current rooms stay the same. Only text operations (no node:path), so the same id comes out on Windows and Linux.
 */
export function normalizeCwd(cwd: string): string {
  let normalized = fromFileUri(stripExtendedPrefix(cwd.trim()));
  normalized = normalized.replace(/^[a-z](?=:(?:[\\/]|$))/, (drive) => drive.toUpperCase());
  normalized = normalized.replace(/\/{2,}/g, '/');
  return normalized.length > 1 ? normalized.replace(/\/+$/, '') : normalized;
}

/** `\\?\UNC\srv\x` → `\\srv\x`; `\\?\C:\x` → `C:\x`. */
function stripExtendedPrefix(text: string): string {
  if (/^\\\\\?\\UNC\\/i.test(text)) return `\\\\${text.slice(8)}`;
  if (text.startsWith('\\\\?\\')) return text.slice(4);
  return text;
}

/** `file:///C:/x` → `C:\x`; `file:///home/x` → `/home/x` (`%xx` decoded). Other text comes back as is. */
function fromFileUri(uri: string): string {
  const match = /^file:\/\/(?:localhost)?(\/.*)$/i.exec(uri);
  if (!match) return uri;
  let path: string;
  try {
    path = decodeURIComponent(match[1]);
  } catch {
    return uri;
  }
  const win = /^\/([a-zA-Z]):(\/.*)?$/.exec(path);
  if (!win) return path;
  const rest = (win[2] ?? '').replace(/\/+$/, '');
  return `${win[1]}:${rest ? rest.replace(/\//g, '\\') : '\\'}`;
}

function segments(path: string): string[] {
  return path.split(/[\\/]+/).filter(Boolean);
}

/** The room ids grouped by the name they have now. */
function groupByName(ids: readonly string[], nameOf: (id: string) => string): Map<string, string[]> {
  const groups = new Map<string, string[]>();
  for (const id of ids) {
    const name = nameOf(id);
    groups.set(name, [...(groups.get(name) ?? []), id]);
  }
  return groups;
}

/** Shows one more parent directory in each room of a group with the same name, when it has one; true = anything grew. */
function deepenCollisions(groups: ReadonlyMap<string, string[]>, depth: Map<string, number>, segs: ReadonlyMap<string, string[]>): boolean {
  let grew = false;
  for (const ids of groups.values()) {
    if (ids.length < 2) continue;
    for (const id of ids) {
      if (depth.get(id)! >= segs.get(id)!.length) continue;
      depth.set(id, depth.get(id)! + 1);
      grew = true;
    }
  }
  return grew;
}

/**
 * Name of each room: the basename of the path; rooms with the same basename get the parent directory(ies) until they are
 * distinct (e.g. "applications/app" and "other/app").
 */
export function roomDisplayNames(rooms: ReadonlyMap<string, string>): Map<string, string> {
  const segs = new Map([...rooms].map(([id, path]) => [id, segments(path)]));
  const depth = new Map([...rooms.keys()].map((id) => [id, 1]));
  const nameOf = (id: string) => {
    const pathSegments = segs.get(id)!;
    return pathSegments.length ? pathSegments.slice(-depth.get(id)!).join('/') : rooms.get(id) || '/';
  };
  for (let guard = 0; guard < 16; guard++) {
    if (!deepenCollisions(groupByName([...rooms.keys()], nameOf), depth, segs)) break;
  }
  return new Map([...rooms.keys()].map((id) => [id, nameOf(id)]));
}

/**
 * Distributes slots: the new room takes the lowest free slot that is not on hold.
 * A freed slot is only reused after `cooldownMs` (the exit animation time).
 */
export class SlotAllocator {
  private slots = new Map<string, number>();
  private freedAt = new Map<number, number>();

  constructor(private readonly cooldownMs = 30_000) {}

  /** Adjusts the allocations to the current set of rooms. Returns true if anything changed. */
  sync(ids: Iterable<string>, now: number): boolean {
    const live = new Set(ids);
    let changed = false;
    for (const [id, slot] of [...this.slots]) {
      if (live.has(id)) continue;
      this.slots.delete(id);
      this.freedAt.set(slot, now);
      changed = true;
    }
    for (const id of live) {
      if (this.slots.has(id)) continue;
      this.slots.set(id, this.firstFree(now));
      changed = true;
    }
    return changed;
  }

  slotOf(id: string): number | undefined {
    return this.slots.get(id);
  }

  private firstFree(now: number): number {
    const used = new Set(this.slots.values());
    for (let slot = 0; ; slot++) {
      if (used.has(slot)) continue;
      const freed = this.freedAt.get(slot);
      if (freed !== undefined && now - freed < this.cooldownMs) continue;
      this.freedAt.delete(slot);
      return slot;
    }
  }
}
