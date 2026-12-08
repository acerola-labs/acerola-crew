// Record -> snapshot: rebuilds the full objects the interface expects from the compact records the day file keeps.
import { copyUsageFields } from './timeline-compact.module';
import type { TimelineAccount, TimelineActivity, TimelineAgent, TimelineRoom } from './timeline.type';
import type { AccountInfo, AccountUsage, Activity, AgentInfo, RoomInfo } from './types.type';

/** The stats of a restored agent: the file does not keep them. */
const ZERO_STATS = { toolCalls: 0, tokensIn: 0, tokensOut: 0, subagents: 0 };

/** Stable id of a rebuilt activity (the file does not keep the original id). */
export function activityId(agentId: string, activity: Pick<TimelineActivity, 'at' | 'kind'>): string {
  return `tl:${agentId}:${activity.at}:${activity.kind}`;
}

/** The activity of an agent rebuilt from its record. */
export function toActivity(agentId: string, stored: TimelineActivity): Activity {
  const out: Activity = { id: activityId(agentId, stored), kind: stored.kind, icon: stored.icon, text: stored.text, at: stored.at };
  if (stored.tool) out.tool = stored.tool;
  if (stored.error) out.error = true;
  return out;
}

/** The optional fields of a restored agent, each as the partial object to add (empty when absent), in the order they are set. */
const RESTORED_AGENT_FIELDS: ReadonlyArray<(stored: TimelineAgent, activity: Activity | undefined) => Partial<AgentInfo>> = [
  (stored) => (stored.provider ? { provider: stored.provider } : {}),
  (stored) => (stored.parentId ? { parentId: stored.parentId } : {}),
  (stored) => (stored.title ? { title: stored.title } : {}),
  (stored) => (stored.waitingFor ? { waitingFor: stored.waitingFor } : {}),
  (_stored, activity) => (activity ? { activity } : {}),
  (stored) => (stored.shells?.length ? { shells: stored.shells.map((job) => ({ ...job })) } : {}),
  (stored) => (stored.background ? { background: true } : {}),
  (stored) => (stored.parts ? { parts: { ...stored.parts } } : {}),
];

/** The full AgentInfo from the stored summary (the fields the file does not keep stay empty). */
export function toAgentInfo(stored: TimelineAgent, recent: Activity[] = []): AgentInfo {
  const activity = stored.activity ? toActivity(stored.id, stored.activity) : undefined;
  const agent: AgentInfo = {
    id: stored.id,
    kind: stored.kind,
    roomId: stored.roomId,
    name: stored.name,
    look: stored.look,
    role: stored.role,
    sessionId: stored.id,
    account: stored.account,
    status: stored.status,
    recent: recent.length ? recent.slice() : activity ? [activity] : [],
    tasks: [],
    startedAt: stored.startedAt,
    lastEventAt: Math.max(stored.statusSince, activity?.at ?? 0),
    statusSince: stored.statusSince,
    stats: { ...ZERO_STATS },
    seed: stored.seed,
  };
  for (const optional of RESTORED_AGENT_FIELDS) Object.assign(agent, optional(stored, activity));
  return agent;
}

/** The RoomInfo from the stored room. */
export function toRoomInfo(stored: TimelineRoom): RoomInfo {
  return { id: stored.id, name: stored.name, path: stored.path, slot: stored.slot, seed: stored.seed, createdAt: stored.createdAt };
}

/** The AccountInfo from the stored account; `collectedAt` stands in for the collection time the file does not keep. */
export function toAccountInfo(stored: TimelineAccount, collectedAt: number): AccountInfo {
  const out: AccountInfo = {
    id: stored.id,
    short: stored.short,
    name: stored.name,
    color: stored.color,
    configDir: '',
    sessions: stored.sessions,
    usageStatus: stored.usageStatus,
  };
  if (stored.provider) out.provider = stored.provider;
  if (stored.plan) out.plan = stored.plan;
  if (stored.usage) {
    const usage: AccountUsage = { source: stored.usage.source, fetchedAt: collectedAt };
    out.usage = copyUsageFields(usage, stored.usage);
  }
  return out;
}
