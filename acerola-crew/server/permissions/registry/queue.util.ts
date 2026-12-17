// What the office sees of the open requests: the oldest of each agent, and how many wait behind a request.
import type { PermissionRequestInfo } from '../../../shared/types.type';
import type { Pending } from './types.type';

/**
 * Oldest request of each agent (without `input`, which only comes out through the detail), with how many wait after
 * it. This is what Office puts in the snapshot.
 */
export function oldestPerAgent(pending: Iterable<Pending>): Map<string, PermissionRequestInfo> {
  const out = new Map<string, PermissionRequestInfo>();
  const counts = new Map<string, number>();
  for (const request of pending) {
    if (request.outcome) continue;
    counts.set(request.agentId, (counts.get(request.agentId) ?? 0) + 1);
    if (out.has(request.agentId)) continue;
    const { input: _input, inputKind: _kind, ...info } = request.info;
    out.set(request.agentId, info);
  }
  for (const [agentId, info] of out) {
    const remaining = (counts.get(agentId) ?? 1) - 1;
    if (remaining > 0) info.queued = remaining;
  }
  return out;
}

/** `{queued}` with how many open requests of the same agent arrived after this one; `{}` when none. */
export function queuedBehind(pending: Iterable<Pending>, request: Pending): { queued?: number } {
  // By arrival order (the Map's), not by createdAt: two requests in the same millisecond would tie and each would count
  // the other as "behind it".
  let count = 0;
  let after = false;
  for (const other of pending) {
    if (other === request) after = true;
    else if (after && !other.outcome && other.agentId === request.agentId) count++;
  }
  return count ? { queued: count } : {};
}
