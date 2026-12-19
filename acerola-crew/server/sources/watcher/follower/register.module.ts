// Puts a subagent in the office, under the agent that spawned it.
import type { Office } from '../../../model/office.module';
import { subagentRole, subagentTypeOf, type SubagentFile, type SubagentMeta } from '../../subagents.module';
import { journalOf } from '../finished.module';
import type { SessionTracker, SubTracker } from '../tracker.type';
import type { SubStart } from './types.type';

type Spawn = SessionTracker['spawns'] extends Map<string, infer Value> ? Value : never;

/** The agent a subagent hangs under: the one that spawned it when it is still alive in the office, else the session's main agent. */
function parentIdOf(office: Office, tracker: SessionTracker, spawn: Spawn | undefined): string {
  if (!spawn || spawn.owner === tracker.key) return tracker.key;
  return office.has(spawn.owner) && !office.isSubDone(spawn.owner) ? spawn.owner : tracker.key;
}

/** Whether the subagent runs in the background: its own request shape wins; without one, how it was spawned. */
function runsInBackground(meta: SubagentMeta | undefined, spawn: Spawn | undefined): boolean {
  return meta?.requestShape ? meta.requestShape !== 'foreground' || !!spawn?.background : !!spawn?.background;
}

/** What it takes to add a subagent to the office. */
export interface RegisterInput {
  tracker: SessionTracker;
  file: SubagentFile;
  meta: SubagentMeta | undefined;
  begin: SubStart;
  idle: boolean;
  now: number;
}

/** Adds the subagent to the office, under the agent that spawned it; returns its tracker, or undefined if the office refused it. */
export function addToOffice(office: Office, input: RegisterInput): SubTracker | undefined {
  const { tracker, file, meta, begin, idle, now } = input;
  const spawn = meta?.toolUseId ? tracker.spawns.get(meta.toolUseId) : undefined;
  const journalLabel = file.runId ? journalOf(tracker, file.runId).get(file.agentId)?.label : undefined;
  const added = office.addSub({
    id: begin.id,
    parentId: parentIdOf(office, tracker, spawn),
    sessionId: tracker.sessionId,
    role: subagentRole(meta, spawn?.subagentType),
    subagentType: subagentTypeOf(meta, spawn?.subagentType),
    title: meta?.description ?? spawn?.description ?? journalLabel,
    background: runsInBackground(meta, spawn),
    startedAt: begin.state.firstAt ?? now,
    idle,
  });
  if (!added) return undefined;
  return { agentId: file.agentId, id: begin.id, file, meta, tail: begin.tail, state: begin.state };
}
