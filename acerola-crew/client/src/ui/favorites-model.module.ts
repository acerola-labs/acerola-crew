// Favorite sessions, pure model: snapshots, merging with the server list and toggling. No DOM and no storage.
import type { AgentInfo, RecentSession, RoomInfo } from '../../../shared/types.type';
import { parseRecentSessions } from './recent-sessions.util';

/** Maximum number of favorite snapshots kept. */
export const MAX_FAVORITES = 100;

/** Result of merging the saved favorites with the server list. */
export type FavoritesSplit = { favorites: RecentSession[]; rest: RecentSession[]; updated: RecentSession[] };

/** Stable key of a session across accounts. */
export function sessionKey(session: Pick<RecentSession, 'account' | 'sessionId'>): string {
  return `${session.account}:${session.sessionId}`;
}

/** Valid snapshots from the saved JSON (reuses parseRecentSessions({ sessions: raw })), without duplicates. */
export function parseFavorites(raw: unknown): RecentSession[] {
  const seen = new Set<string>();
  return parseRecentSessions({ sessions: raw }).filter((session) => {
    const key = sessionKey(session);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Snapshot of a favorite the server no longer lists: ended and without an agent. */
function snapshotOf(session: RecentSession): RecentSession {
  const { agentId: _agentId, ...rest } = session;
  return { ...rest, open: false };
}

/** Newest first. */
function byNewest(first: RecentSession, second: RecentSession): number {
  return second.lastAt - first.lastAt;
}

/** The list cut to MAX_FAVORITES, dropping the oldest lastAt. */
function capFavorites(list: RecentSession[]): RecentSession[] {
  return list.length > MAX_FAVORITES ? [...list].sort(byNewest).slice(0, MAX_FAVORITES) : list;
}

/**
 * Merges favorites with the server list. favorites: the server version when it exists, otherwise the snapshot with
 * open=false and no agentId; newest lastAt first. rest: server sessions that are not favorites. updated: snapshots to save.
 */
export function splitFavorites(saved: readonly RecentSession[], sessions: readonly RecentSession[]): FavoritesSplit {
  const server = new Map(sessions.map((session) => [sessionKey(session), session]));
  const favoriteKeys = new Set(saved.map(sessionKey));
  const favorites = saved.map((favorite) => server.get(sessionKey(favorite)) ?? snapshotOf(favorite)).sort(byNewest);
  const rest = sessions.filter((session) => !favoriteKeys.has(sessionKey(session)));
  const updated = capFavorites(
    saved.map((favorite) => {
      const live = server.get(sessionKey(favorite));
      return live ? snapshotOf(live) : favorite;
    }),
  );
  return { favorites, rest, updated };
}

/** Toggles a session: returns the new saved list (adds the ended snapshot; cuts to MAX_FAVORITES by oldest lastAt). */
export function toggleFavorite(saved: readonly RecentSession[], session: RecentSession): RecentSession[] {
  const key = sessionKey(session);
  if (saved.some((favorite) => sessionKey(favorite) === key)) return saved.filter((favorite) => sessionKey(favorite) !== key);
  return capFavorites([...saved, snapshotOf(session)]);
}

/** The project cwd encoded the way the server does (every non-alphanumeric character becomes "-"). */
function encodeProjectDir(path: string | undefined): string {
  return path ? path.replace(/[^a-zA-Z0-9]/g, '-') : '';
}

/**
 * Snapshot of an agent's session for the drawer star; null when there is no session of its own in the history (subagent)
 * or the agent is fictitious (demo). Account and sessionId are the same ones /api/sessions/recent returns: the server
 * matches the open agent with the session by (account, sessionId) (openMainAgent), for the three providers.
 */
export function agentSession(agent: AgentInfo, room: Pick<RoomInfo, 'path'> | undefined, demo: boolean): RecentSession | null {
  if (demo || agent.kind !== 'main' || !agent.account || !agent.sessionId) return null;
  const session: RecentSession = {
    account: agent.account,
    sessionId: agent.sessionId,
    projectDir: encodeProjectDir(room?.path),
    lastAt: agent.lastEventAt || agent.startedAt,
    firstAt: agent.startedAt,
    size: 0,
    open: false,
  };
  if (agent.provider === 'codex') session.provider = 'codex';
  if (room?.path) session.project = room.path;
  if (agent.title) session.title = agent.title;
  return session;
}
