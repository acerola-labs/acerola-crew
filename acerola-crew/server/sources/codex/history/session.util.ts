// Small pure helpers of the Codex history: the session of a row, thread classification, times from names and a bounded map.
import { join, relative } from 'node:path';
import type { RecentSession } from '../../../../shared/types.type';
import { encodeCwd } from '../../watcher.module';
import type { RolloutMeta } from '../rollout/rollout.util';
import type { Row } from './types.type';

/** sessions/AAAA/MM/DD at the end of a rollouts folder path. */
const DAY_DIR = /(\d{4})[\\/](\d{2})[\\/](\d{2})$/;

/** The recent session the page shows for a row (the thread name, when there is one, beats the first instruction). */
export function toSession(row: Row, names: ReadonlyMap<string, string>): RecentSession {
  const { c: candidate, summary: rollout } = row;
  const cwd = rollout.meta?.cwd;
  const out: RecentSession = {
    account: candidate.account,
    provider: 'codex',
    sessionId: candidate.threadId,
    projectDir: cwd ? encodeCwd(cwd) : relative(candidate.dir, join(candidate.path, '..')) || 'sessions',
    lastAt: row.lastAt,
    size: candidate.size,
    open: !!candidate.agentId,
  };
  if (cwd) out.project = cwd;
  const title = names.get(candidate.threadId) ?? rollout.title;
  if (title) out.title = title;
  if (rollout.firstAt !== undefined) out.firstAt = rollout.firstAt;
  if (candidate.agentId) out.agentId = candidate.agentId;
  return out;
}

/** Subagent (spawn_agent) or internal Codex thread (guardian, review, compaction...). */
export function isSide(meta: RolloutMeta | undefined): boolean {
  return !!meta && (meta.internal || meta.parentThreadId !== undefined);
}

/** Creation of the thread from the UUIDv7 (the top 48 bits are the epoch in ms); undefined if the id is not v7. */
export function uuidV7Time(id: string): number | undefined {
  return id[14] === '7' ? parseInt(id.slice(0, 8) + id.slice(9, 13), 16) : undefined;
}

/** End of the day of a sessions/AAAA/MM/DD folder (in UTC; the slack covers the time zone of whoever wrote it); undefined outside one. */
export function dayEndOf(dir: string): number | undefined {
  const match = DAY_DIR.exec(dir);
  return match ? Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + 1) : undefined;
}
