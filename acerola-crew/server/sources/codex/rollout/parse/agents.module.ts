// Children of the multi-agent: spawn_agent seen in progress, the child born (SubAgentActivity started or the completed
// CollabAgentToolCall) and the other collaboration calls.
import { describeTool } from '../../../../../shared/activity/activity.module';
import { plainText } from '../mask.module';
import { isThreadId } from '../meta.util';
import { agentTask, titleText } from '../state.module';
import { describeCodexTool } from '../tools.util';
import { str, type Rec } from '../util.util';
import { setCapped } from './dispatch.util';
import type { LineEmitter } from './emitter.module';

/** spawn_agent called: keeps the child's title until SubAgentActivity started (the same call_id). */
export function rememberSpawn(emitter: LineEmitter, callId: string, title: string): void {
  if (emitter.state.spawns.has(callId)) return;
  setCapped(emitter.state.spawns, callId, { title, counted: false });
}

/**
 * A child was born (SubAgentActivity started or CollabAgentToolCall spawn_agent): counts it once per id and emits the
 * spawn with the title saved from spawn_agent (otherwise `fallback`). Returns the title ('' = no title), or undefined if
 * this id had already been counted.
 */
function spawned(emitter: LineEmitter, birth: { id?: string; child: unknown; fallback: string }): string | undefined {
  const { state } = emitter;
  const known = birth.id !== undefined ? state.spawns.get(birth.id) : undefined;
  if (known?.counted) return undefined;
  const title = known?.title || birth.fallback;
  if (birth.id !== undefined) setCapped(state.spawns, birth.id, { title, counted: true });
  state.stats.subagents++;
  emitter.changed();
  if (title) emitter.out.signals.push(spawnSignal(birth.child, title));
  return title;
}

/** The 'spawn' signal, with the child's thread id when it is a valid one. */
function spawnSignal(child: unknown, title: string): { type: 'spawn'; childThreadId?: string; title: string } {
  return isThreadId(child) ? { type: 'spawn', childThreadId: child, title } : { type: 'spawn', title };
}

/**
 * Multiagent v2: only `started` matters (it counts the child and emits the spawn; without the spawn_agent seen, it becomes the
 * delegation activity). interacted/completed/interrupted are left out: no activity, count or progress (the child's completed
 * arrives in the parent's rollout and must not remove its wait for approval).
 */
export function subAgentActivity(emitter: LineEmitter, item: Rec, id: string | undefined): void {
  if (item.kind !== 'started') return;
  const seen = id !== undefined && emitter.state.spawns.has(id);
  const task = agentTask(str(item.agent_path));
  const title = spawned(emitter, { id, child: item.agent_thread_id, fallback: task ? titleText(task) : '' });
  if (title === undefined) return;
  emitter.done(id);
  if (seen) return; // the delegation activity already came out with spawn_agent (same id)
  const { desc, tool } = describeCodexTool('spawn_agent', { message: title || undefined });
  emitter.push(desc, { key: id, tool, callId: id });
}

/** The first receiver thread id of a collaboration call, as it came. */
function firstReceiver(item: Rec): unknown {
  return Array.isArray(item.receiver_thread_ids) ? item.receiver_thread_ids[0] : undefined;
}

/** CollabAgentToolCall: a spawn_agent counts the child; every collaboration call becomes the tool activity. */
export function collabAgentToolCall(emitter: LineEmitter, item: Rec, id: string | undefined): void {
  const tool = str(item.tool) ?? 'spawn_agent';
  if (tool === 'spawn_agent') {
    const prompt = plainText(item.prompt);
    spawned(emitter, { id, child: firstReceiver(item), fallback: prompt ? titleText(prompt) : '' });
  }
  emitter.done(id);
  const { desc, tool: name } = describeCodexTool(tool, { prompt: item.prompt }, undefined, emitter.from());
  emitter.push(desc, { key: id, tool: name, callId: id });
  emitter.progress();
}

/** The Plan item: the "exit plan mode" activity. */
export function planItem(emitter: LineEmitter, id: string | undefined): void {
  emitter.push(describeTool('ExitPlanMode', {}), { key: id, tool: 'Plan' });
}
