// Project city: the office rooms (one per cwd) grouped by project. Claude Code worktrees
// (<project>/.claude/worktrees/<name>) go into the project's building; the district is the drive (C:, D:) or "/" outside Windows.
import type { AgentStatus, OfficeSnapshot } from './types.type';

/** The rooms and sessions of one project: one building of the project city. */
export interface ProjectGroup {
  /** Project root (the room path without the worktree part). Stable key of the building. */
  root: string;
  name: string;
  district: string;
  roomIds: string[];
  /** Status of the project's main agents, one per session (the lit windows of the building). */
  sessions: AgentStatus[];
}

/** Project size measured by the server (GET /api/projects); null = could not be measured (no git, no access). */
export interface ProjectSize {
  root: string;
  commits: number | null;
  files: number | null;
}

const WORKTREE = /[\\/]\.(?:claude|codex)[\\/]worktrees[\\/][^\\/]+$/i;

/** The project root of a room path: the path without the worktree part. */
export function projectRoot(path: string): string {
  return path.replace(WORKTREE, '');
}

/** The district of a path: its drive letter ("C:") or "/" outside Windows. */
export function districtOf(path: string): string {
  const drive = /^([a-z]):/i.exec(path);
  return drive ? `${drive[1].toUpperCase()}:` : '/';
}

function basename(path: string): string {
  return (
    path
      .split(/[\\/]+/)
      .filter(Boolean)
      .pop() ?? path
  );
}

/** The office buildings, in order of arrival of each project's first room. */
export function groupProjects(snap: Pick<OfficeSnapshot, 'rooms' | 'agents'>): ProjectGroup[] {
  const byRoot = new Map<string, ProjectGroup>();
  const byRoom = new Map<string, ProjectGroup>();
  for (const room of [...snap.rooms].sort((first, second) => first.slot - second.slot)) {
    const root = projectRoot(room.path);
    let group = byRoot.get(root.toLowerCase());
    if (!group) {
      group = { root, name: basename(root), district: districtOf(root), roomIds: [], sessions: [] };
      byRoot.set(root.toLowerCase(), group);
    }
    group.roomIds.push(room.id);
    byRoom.set(room.id, group);
  }
  for (const agent of snap.agents) if (agent.kind === 'main') byRoom.get(agent.roomId)?.sessions.push(agent.status);
  return [...byRoot.values()];
}

/** Same project? Windows paths are case-insensitive. */
export function sameRoot(first: string, second: string): boolean {
  return first.toLowerCase() === second.toLowerCase();
}

/** The office with only the rooms (and agents) of one project: the "inside the building" view. */
export function onlyProject(snap: OfficeSnapshot, root: string): OfficeSnapshot {
  const rooms = snap.rooms.filter((room) => sameRoot(projectRoot(room.path), root));
  const ids = new Set(rooms.map((room) => room.id));
  return { ...snap, rooms, agents: snap.agents.filter((agent) => ids.has(agent.roomId)) };
}
