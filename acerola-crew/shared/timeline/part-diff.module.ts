// Differences between two frames, and applying them back to rebuild the state.
import type { TimelineAgent, TimelineChanges, TimelineFrame, TimelinePatch } from './timeline.type';

/** Whether two values are the same: identical, or objects with the same JSON. */
function same(first: unknown, second: unknown): boolean {
  if (first === second) return true;
  if (typeof first !== 'object' || typeof second !== 'object' || first === null || second === null) return false;
  return JSON.stringify(first) === JSON.stringify(second);
}

/** The fields that changed from `previous` to `next` (`null` = the field is gone); null when nothing changed. */
function patchOf<T extends object>(previous: T, next: T): TimelinePatch<T> | null {
  const before = previous as Record<string, unknown>;
  const after = next as Record<string, unknown>;
  let patch: Record<string, unknown> | null = null;
  for (const key of Object.keys(after)) if (!same(before[key], after[key])) (patch ??= {})[key] = after[key];
  for (const key of Object.keys(before)) if (!(key in after)) (patch ??= {})[key] = null;
  return patch as TimelinePatch<T> | null;
}

/** The entries that changed as whole values (new or different), and `null` for the ones that left. */
function diffWhole<T>(previous: Map<string, T>, next: Map<string, T>): [string, T | null][] {
  const out: [string, T | null][] = [];
  for (const [id, value] of next) if (!same(previous.get(id), value)) out.push([id, value]);
  for (const id of previous.keys()) if (!next.has(id)) out.push([id, null]);
  return out;
}

/** The agents that changed: a new one comes complete, a changed one as a patch, one that left as `null`. */
function diffAgents(
  previous: Map<string, TimelineAgent>,
  next: Map<string, TimelineAgent>,
): [string, TimelinePatch<TimelineAgent> | null][] {
  const out: [string, TimelinePatch<TimelineAgent> | null][] = [];
  for (const [id, agent] of next) {
    const before = previous.get(id);
    const patch = before ? patchOf(before, agent) : agent;
    if (patch) out.push([id, patch]);
  }
  for (const id of previous.keys()) if (!next.has(id)) out.push([id, null]);
  return out;
}

/** What changed from `previous` to `next` (null = nothing the player draws). */
export function diffFrames(previous: TimelineFrame, next: TimelineFrame): TimelineChanges | null {
  const out: TimelineChanges = {};
  const rooms = diffWhole(previous.rooms, next.rooms);
  if (rooms.length) out.rooms = rooms;
  const agents = diffAgents(previous.agents, next.agents);
  if (agents.length) out.agents = agents;
  const accounts = diffWhole(previous.accounts, next.accounts);
  if (accounts.length) out.accounts = accounts;
  return out.rooms || out.agents || out.accounts ? out : null;
}

/** Whether a patch carries every field an agent needs, so that it can stand for a new agent. */
const isFullAgent = (patch: TimelinePatch<TimelineAgent>): patch is TimelineAgent =>
  typeof patch.id === 'string' &&
  typeof patch.roomId === 'string' &&
  typeof patch.name === 'string' &&
  typeof patch.status === 'string' &&
  typeof patch.seed === 'number';

/** The object without the fields that are `null`. */
function withoutNulls<T extends object>(value: T): T {
  const out: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(value)) if (field !== null) out[key] = field;
  return out as T;
}

/** Sets the entries of a map from a list of changes: a value replaces, `null` removes. */
function applyWhole<T>(target: Map<string, T>, entries: [string, T | null][] | undefined): void {
  for (const [id, value] of entries ?? []) {
    if (value) target.set(id, value);
    else target.delete(id);
  }
}

/** Applies one agent patch; a patch for an unknown agent is kept only when it comes complete. */
function applyAgentPatch(agents: Map<string, TimelineAgent>, id: string, patch: TimelinePatch<TimelineAgent> | null): void {
  if (!patch) {
    agents.delete(id);
    return;
  }
  const current = agents.get(id);
  if (!current) {
    if (isFullAgent(patch)) agents.set(id, withoutNulls(patch) as TimelineAgent);
    return;
  }
  const next: Record<string, unknown> = { ...current };
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete next[key];
    else next[key] = value;
  }
  agents.set(id, next as unknown as TimelineAgent);
}

/**
 * Applies the changes (without altering the old objects: changed agents become new objects, so snapshots already delivered to
 * the interface stay valid). A patch for an unknown agent that does not come complete (a line lost in the file) is ignored:
 * the next keyframe fixes it.
 */
export function applyChanges(frame: TimelineFrame, changes: TimelineChanges): void {
  applyWhole(frame.rooms, changes.rooms);
  applyWhole(frame.accounts, changes.accounts);
  for (const [id, patch] of changes.agents ?? []) applyAgentPatch(frame.agents, id, patch);
}
