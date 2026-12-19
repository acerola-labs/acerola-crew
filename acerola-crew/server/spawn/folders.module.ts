// Suggested folders in "New agent": the projects you worked on last, so you can pick one with a tap instead of
// remembering the path. They come from the session history (the `cwd` of the transcripts, from every account and tool)
// and from the office rooms. Agent worktrees (<project>/.claude/worktrees/<name>) count as the project; temporary
// folders (and the scratch-workspaces of the Claude app) are left out. Plain Node: it only joins and sorts (who reads the
// transcripts is sources/history.ts).

/** A project folder suggested in "New agent", with its latest activity and session count. */
export interface SpawnFolder {
  /** Absolute path on the computer running the Claude app. */
  path: string;
  /** Short name (last part of the path). */
  name: string;
  /** Latest activity (epoch ms; 0 = only the room, no time). */
  lastAt: number;
  /** Recent sessions in this folder. */
  sessions: number;
}

/** How many folders are suggested at most. */
export const FOLDERS_LIMIT = 15;

/** Temporary folders of macOS and Linux, and the Windows %TEMP% (C:\Users\<name>\AppData\Local\Temp). */
const TEMP =
  /^(?:(\/private)?\/(tmp|var\/folders|var\/tmp)(\/|$)|[A-Za-z]:[\\/]Users[\\/][^\\/]+[\\/]AppData[\\/]Local[\\/]Temp([\\/]|$))/i;
/** Disposable folders that the Claude desktop app creates for sessions without a project (macOS and Windows). */
const SCRATCH = /[\\/](Application Support|AppData[\\/]Roaming)[\\/]Claude[\\/]scratch-workspaces[\\/]/;
const WORKTREE = /^(.*?)[\\/]\.(claude|codex)[\\/]worktrees[\\/][^\\/]+([\\/].*)?$/;

function absolute(path: string): boolean {
  return path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path);
}

/** The project folder for a session path (a worktree becomes its project; temporary or relative = undefined). */
export function projectFolder(raw: string | undefined): string | undefined {
  const trimmed = raw?.trim().replace(/[\\/]+$/, '');
  if (!trimmed || !absolute(trimmed) || TEMP.test(trimmed) || SCRATCH.test(trimmed)) return undefined;
  const worktree = WORKTREE.exec(trimmed);
  return worktree ? worktree[1] || undefined : trimmed;
}

/** Joins sessions and rooms into unique folders, from the most recent activity to the oldest. */
export function recentFolders(
  sessions: ReadonlyArray<{ project?: string; lastAt: number }>,
  rooms: ReadonlyArray<{ path?: string; lastAt?: number }>,
  limit = FOLDERS_LIMIT,
): SpawnFolder[] {
  const byPath = new Map<string, SpawnFolder>();
  const add = (raw: string | undefined, lastAt: number, session: boolean) => {
    const path = projectFolder(raw);
    if (!path) return;
    const current = byPath.get(path);
    if (current) {
      current.lastAt = Math.max(current.lastAt, lastAt);
      if (session) current.sessions++;
    } else byPath.set(path, { path, name: path.split(/[\\/]/).pop() || path, lastAt, sessions: session ? 1 : 0 });
  };
  for (const sessionInfo of sessions) add(sessionInfo.project, sessionInfo.lastAt, true);
  for (const room of rooms) add(room.path, room.lastAt ?? 0, false);
  return [...byPath.values()].sort((left, right) => right.lastAt - left.lastAt || left.path.localeCompare(right.path)).slice(0, limit);
}
