// Grouping of the snapshot into rooms -> agents -> subagents, with the text search and the account filter. Pure functions
// (no DOM), tested in ui/model.module.test.ts.
import type { AccountInfo, AgentInfo, OfficeSnapshot, RoomInfo } from '../../../shared/types.type';
import { engineName } from '../../../shared/engines.module';
import { byArrival, roleLabel, sortByUrgency, STATUS_LABEL } from './agent-status.module';
import { normalizeSearch } from './format.module';
import { aggregateTasks, type TaskProgress } from './task-progress.util';

/** Account position given to an account that is not in the snapshot order (it goes last). */
const UNKNOWN_ACCOUNT_ORDER = 99;
/** Separator between the searchable fields, so a term cannot match across two of them. */
const SEARCH_FIELD_SEPARATOR = ' \x01 ';

/** The filters of the agent list. */
export interface AgentFilter {
  /** Free text: name, role, title, room, path or account. */
  query: string;
  /** Hidden accounts (AccountInfo.id). */
  hiddenAccounts: ReadonlySet<string>;
  /** Dismissed agents (ui/dismiss.util.ts), already with their subagents. */
  dismissed?: ReadonlySet<string>;
}

/** A main agent with its visible subagents. */
export interface AgentNode {
  agent: AgentInfo;
  /** Visible subagents (after filters), ordered by arrival. */
  subs: AgentInfo[];
  /** Total subagents present in the snapshot (independent of the filter). */
  subTotal: number;
}

/** A room with its agents. */
export interface RoomGroup {
  room: RoomInfo;
  /** Accounts present in the room (ids, in the order of the snapshot's `accounts`). */
  accounts: string[];
  nodes: AgentNode[];
  /** All the agents of the room (unfiltered). */
  agents: AgentInfo[];
  tasks: TaskProgress;
  /** How many agents of the room pass the filter. */
  matches: number;
}

/** What the search looks at for an account (the tool is included: "codex" finds the Codex agents). */
function accountText(account: AccountInfo | undefined): string {
  if (!account) return '';
  return [
    account.short,
    account.name,
    account.email ?? '',
    account.id,
    account.provider === 'codex' ? `Codex ${engineName('codex')}` : '',
  ].join(' ');
}

/** The text a search looks at for an agent. */
function searchableText(agent: AgentInfo, room: RoomInfo | undefined, account: AccountInfo | undefined): string {
  return [
    agent.name,
    roleLabel(agent),
    agent.title ?? '',
    room?.name ?? '',
    room?.path ?? '',
    accountText(account),
    agent.activity?.text ?? '',
    // Whoever waits for a shell also shows up when searching "shell" (or by the command label).
    agent.status === 'shell' ? STATUS_LABEL.shell : '',
    ...(agent.shells ?? []).map((job) => `shell ${job.label}`),
  ].join(SEARCH_FIELD_SEPARATOR);
}

/** True if the agent matches the text search (accent- and case-insensitive). */
export function matchesQuery(agent: AgentInfo, room: RoomInfo | undefined, account: AccountInfo | undefined, query: string): boolean {
  const normalized = normalizeSearch(query);
  if (!normalized) return true;
  const haystack = normalizeSearch(searchableText(agent, room, account));
  return normalized.split(/\s+/).every((term) => haystack.includes(term));
}

/** The agents of each room, in the snapshot order. */
function agentsByRoom(agents: readonly AgentInfo[]): Map<string, AgentInfo[]> {
  const byRoom = new Map<string, AgentInfo[]>();
  for (const agent of agents) {
    const list = byRoom.get(agent.roomId) ?? [];
    list.push(agent);
    byRoom.set(agent.roomId, list);
  }
  return byRoom;
}

/** Subagents under a top node, in tree order (each grandchild right after its parent). Codex links a sub of a sub to the right parent. */
function subtreeOf(agent: AgentInfo, subsOf: ReadonlyMap<string, AgentInfo[]>): AgentInfo[] {
  const direct = subsOf.get(agent.id) ?? [];
  // On Claude the list keeps only the direct children, as it always did.
  if (agent.provider !== 'codex') return direct;
  return direct.flatMap((sub) => [sub, ...subtreeOf(sub, subsOf)]);
}

/** Splits the agents of a room into top-level ones and the subagents of each parent. A sub whose parent is not in the room becomes top level. */
function splitTree(agents: readonly AgentInfo[]): { top: AgentInfo[]; subsOf: Map<string, AgentInfo[]> } {
  const ids = new Set(agents.map((agent) => agent.id));
  const subsOf = new Map<string, AgentInfo[]>();
  const top: AgentInfo[] = [];
  for (const agent of agents) {
    if (agent.kind === 'sub' && agent.parentId && ids.has(agent.parentId)) {
      const list = subsOf.get(agent.parentId) ?? [];
      list.push(agent);
      subsOf.set(agent.parentId, list);
    } else {
      top.push(agent);
    }
  }
  return { top, subsOf };
}

/** What `buildNodes` needs to decide who shows. */
interface NodeFilter {
  /** Does the agent pass the account and text filters? */
  visible: (agent: AgentInfo) => boolean;
  hidden: ReadonlySet<string>;
}

/** The nodes of a room: a top agent shows if it or some subagent matches; if the top matches, all its subs show (except hidden accounts). */
function buildNodes(
  top: readonly AgentInfo[],
  subsOf: ReadonlyMap<string, AgentInfo[]>,
  filter: NodeFilter,
): { nodes: AgentNode[]; matches: number } {
  const nodes: AgentNode[] = [];
  let matches = 0;
  for (const agent of top) {
    const subs = subtreeOf(agent, subsOf);
    const selfVisible = filter.visible(agent);
    const visibleSubs = selfVisible ? subs.filter((sub) => !filter.hidden.has(sub.account)) : subs.filter(filter.visible);
    if (!selfVisible && visibleSubs.length === 0) continue;
    matches += (selfVisible ? 1 : 0) + visibleSubs.length;
    nodes.push({ agent, subs: visibleSubs, subTotal: subs.length });
  }
  return { nodes, matches };
}

/** What the grouping reads once per call. */
interface GroupingContext {
  accounts: ReadonlyMap<string, AccountInfo>;
  accountOrder: ReadonlyMap<string, number>;
  query: string;
  hidden: ReadonlySet<string>;
  dismissed: ReadonlySet<string>;
  /** Is any filter active? */
  filtering: boolean;
}

/** One room as a group, or null when the filters leave it with nothing to show. */
function groupRoom(room: RoomInfo, roomAgents: readonly AgentInfo[], context: GroupingContext): RoomGroup | null {
  // Dismissed agents are in neither the list nor the room counts: for this page they are not here.
  const agents = roomAgents.filter((agent) => !context.dismissed.has(agent.id)).sort(byArrival);
  const visible = (agent: AgentInfo) =>
    !context.hidden.has(agent.account) && matchesQuery(agent, room, context.accounts.get(agent.account), context.query);
  const { top, subsOf } = splitTree(agents);
  const { nodes, matches } = buildNodes(top, subsOf, { visible, hidden: context.hidden });
  if (context.filtering && nodes.length === 0) return null;
  const present = [...new Set(agents.map((agent) => agent.account))].sort(
    (x, y) => (context.accountOrder.get(x) ?? UNKNOWN_ACCOUNT_ORDER) - (context.accountOrder.get(y) ?? UNKNOWN_ACCOUNT_ORDER),
  );
  return { room, accounts: present, nodes, agents, tasks: aggregateTasks(agents), matches };
}

/**
 * Groups the snapshot into rooms (ordered by slot) -> main agents -> subagents.
 * Subagents whose parent is not in the same room become first-level items.
 * With a filter: a main agent shows if it or some subagent matches; if the main one matches, all its subs show.
 * Rooms with no visible agent are left out (except with no active filter).
 */
export function groupRooms(snap: Pick<OfficeSnapshot, 'rooms' | 'agents' | 'accounts'> | null, filter?: AgentFilter): RoomGroup[] {
  if (!snap) return [];
  const query = filter?.query.trim() ?? '';
  const hidden = filter?.hiddenAccounts ?? new Set<string>();
  const dismissed = filter?.dismissed ?? new Set<string>();
  const context: GroupingContext = {
    accounts: new Map(snap.accounts.map((account) => [account.id, account])),
    accountOrder: new Map(snap.accounts.map((account, index) => [account.id, index])),
    query,
    hidden,
    dismissed,
    // Dismissing also filters: a room where everyone was dismissed leaves the list, as it leaves the office.
    filtering: query.length > 0 || hidden.size > 0 || dismissed.size > 0,
  };
  const byRoom = agentsByRoom(snap.agents);
  const groups: RoomGroup[] = [];
  for (const room of [...snap.rooms].sort((first, second) => first.slot - second.slot)) {
    const group = groupRoom(room, byRoom.get(room.id) ?? [], context);
    if (group) groups.push(group);
  }
  return groups;
}

/**
 * Indent level of each sub of the bar list (1 = direct child of the main one). A sub of a sub, which comes right after its
 * parent, gets one level more; without the parent in the list (search), it stays at 1. On Claude the list only has direct children: all at 1.
 */
export function subLevels(subs: readonly Pick<AgentInfo, 'id' | 'parentId'>[]): Map<string, number> {
  const levels = new Map<string, number>();
  for (const sub of subs) levels.set(sub.id, (sub.parentId ? (levels.get(sub.parentId) ?? 0) : 0) + 1);
  return levels;
}

/** Direct subagents of `agent` for the drawer, by urgency. A Codex sub also lists its own; a Claude one does not. */
export function subagentsOf(agent: Pick<AgentInfo, 'id' | 'kind' | 'provider'>, agents: readonly AgentInfo[]): AgentInfo[] {
  if (agent.kind === 'sub' && agent.provider !== 'codex') return [];
  return sortByUrgency(agents.filter((sub) => sub.parentId === agent.id));
}

/** Distinct accounts present in a list of agents, in the order of the snapshot's accounts. */
export function accountsOf(agents: readonly Pick<AgentInfo, 'account'>[], accounts: readonly Pick<AccountInfo, 'id'>[]): string[] {
  const present = new Set(agents.map((agent) => agent.account));
  const ordered = accounts.map((account) => account.id).filter((id) => present.has(id));
  for (const id of present) if (!ordered.includes(id)) ordered.push(id);
  return ordered;
}
