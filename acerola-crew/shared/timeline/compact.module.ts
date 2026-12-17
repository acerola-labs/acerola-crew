// Snapshot -> record: keeps only the fields the world and the interface use to draw, with long texts cut.
import type { TimelineAccount, TimelineActivity, TimelineAgent, TimelineRoom, TimelineShell } from './timeline.type';
import type { AccountInfo, AccountUsage, Activity, AgentInfo, RoomInfo, ShellJob } from '../types.type';

/** Titles and long texts are cut (the day file has a size limit). */
const MAX_TITLE = 160;
const MAX_TEXT = 120;

/** The usage fields the timeline keeps, shared by the account the timeline stores and the one it restores. */
export type UsageFields = Pick<AccountUsage, 'fiveHour' | 'sevenDay' | 'windows' | 'noQuota'>;

const clip = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** Copies the usage windows (and the no-quota flag) from `source` into `target`, in the order the stored format uses. */
export function copyUsageFields<T extends UsageFields>(target: T, source: UsageFields): T {
  if (source.fiveHour) target.fiveHour = { ...source.fiveHour };
  if (source.sevenDay) target.sevenDay = { ...source.sevenDay };
  if (source.windows?.length) target.windows = source.windows.map((window) => ({ ...window }));
  if (source.noQuota) target.noQuota = true;
  return target;
}

/** The last activity of an agent as the timeline stores it. */
export function compactActivity(activity: Activity): TimelineActivity {
  const out: TimelineActivity = { kind: activity.kind, icon: activity.icon, text: clip(activity.text, MAX_TEXT), at: activity.at };
  if (activity.tool) out.tool = activity.tool;
  if (activity.error) out.error = true;
  return out;
}

/** A shell without its full command. */
export function compactShell(job: ShellJob): TimelineShell {
  return { id: job.id, label: clip(job.label, MAX_TEXT), startedAt: job.startedAt, background: job.background, kind: job.kind };
}

/** The agent fields that exist only sometimes, each as the partial object to add (empty when the field is absent), in the stored order. */
const OPTIONAL_AGENT_FIELDS: ReadonlyArray<(agent: AgentInfo) => Partial<TimelineAgent>> = [
  (agent) => (agent.provider ? { provider: agent.provider } : {}),
  (agent) => (agent.parentId ? { parentId: agent.parentId } : {}),
  (agent) => (agent.waitingFor ? { waitingFor: agent.waitingFor } : {}),
  (agent) => (agent.activity ? { activity: compactActivity(agent.activity) } : {}),
  (agent) => (agent.background ? { background: true } : {}),
  (agent) => (agent.parts && Object.keys(agent.parts).length ? { parts: { ...agent.parts } } : {}),
  (agent) => (agent.title ? { title: clip(agent.title, MAX_TITLE) } : {}),
  (agent) => (agent.shells?.length ? { shells: agent.shells.map(compactShell) } : {}),
];

/** An agent as the timeline stores it; `demo` marks the agents of the demo mode. */
export function compactAgent(agent: AgentInfo, demo = false): TimelineAgent {
  const out: TimelineAgent = {
    id: agent.id,
    kind: agent.kind,
    roomId: agent.roomId,
    name: agent.name,
    look: agent.look,
    role: agent.role,
    account: agent.account,
    status: agent.status,
    statusSince: agent.statusSince,
    startedAt: agent.startedAt,
    seed: agent.seed,
  };
  for (const optional of OPTIONAL_AGENT_FIELDS) Object.assign(out, optional(agent));
  if (demo) out.demo = true;
  return out;
}

/** A room as the timeline stores it. */
export function compactRoom(room: RoomInfo, demo = false): TimelineRoom {
  const out: TimelineRoom = { id: room.id, name: room.name, path: room.path, slot: room.slot, seed: room.seed, createdAt: room.createdAt };
  if (demo) out.demo = true;
  return out;
}

/** An account as the timeline stores it: no e-mail, organization or folder, and usage without the time it was collected. */
export function compactAccount(account: AccountInfo, demo = false): TimelineAccount {
  const out: TimelineAccount = {
    id: account.id,
    short: account.short,
    name: account.name,
    color: account.color,
    sessions: account.sessions,
    usageStatus: account.usageStatus,
  };
  if (account.provider) out.provider = account.provider;
  if (account.plan) out.plan = account.plan;
  if (account.usage) {
    const usage: NonNullable<TimelineAccount['usage']> = { source: account.usage.source };
    out.usage = copyUsageFields(usage, account.usage);
  }
  if (demo) out.demo = true;
  return out;
}
