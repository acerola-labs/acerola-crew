// Agent row (avatar, name, account, role, status and activity), used in the sidebar and in the drawer.
// With the turn finished and an end-of-turn question waiting (AgentInfo.reply), the activity line shows the question:
// that is how you see, from the sidebar, who is waiting for an answer (answering happens in the drawer or in the terminal,
// ui/reply.component.ts).
import type { AccountInfo, AgentInfo } from '../../../shared/types.type';
import { createAvatar, updateAvatar, type AvatarSize } from './avatar.component';
import { h, setAttr, setHidden, setStyleVar, setText, setTitle, setVariant } from './dom.component';
import { formatDuration } from './format.module';
import { activityFallback, shellLine, shellWaitIn, statusLabel, type ShellWait } from './model.module';
import { replyActivity } from './reply.component';
import {
  createAccountChip,
  createActivityLine,
  createRoleBadge,
  createStatusDot,
  updateAccountChip,
  updateActivityLine,
  updateRoleBadge,
  updateShellActivityLine,
  updateStatusDot,
} from './widgets.component';
import { tr } from '../../../shared/i18n.module';

/** How long a main agent must be idle before the time replaces the "Principal" badge. */
const IDLE_SHOWN_AFTER_MS = 60_000;

/** The parts of a row that are updated after it was built. */
interface RowRefs {
  avatar: HTMLElement;
  name: HTMLElement;
  chip: HTMLElement;
  role: HTMLElement;
  dot: HTMLElement;
  activity: HTMLElement;
  /** Session title (what it is about), as in the hover of the character. */
  task: HTMLElement;
  /** How long it has been idle (in place of "Principal"). */
  since: HTMLElement;
  size: AvatarSize;
}

/** Everything one update of a row needs. */
interface RowUpdate {
  row: HTMLElement;
  refs: RowRefs;
  agent: AgentInfo;
  account: AccountInfo | undefined;
  now: number;
}

const refs = new WeakMap<HTMLElement, RowRefs>();

/** Builds the row of an agent; `onPick` gets the agent id when the row is clicked. */
export function createAgentRow(agent: AgentInfo, onPick: (id: string) => void, size: AvatarSize = 'md'): HTMLButtonElement {
  const avatar = createAvatar(agent, size);
  const name = h('span', { class: 'ui-agent__name' });
  const chip = createAccountChip('sm');
  const role = createRoleBadge();
  const dot = createStatusDot();
  const activity = createActivityLine();
  const task = h('span', { class: 'ui-agent__task', hidden: true });
  const since = h('span', { class: 'ui-agent__since', hidden: true });
  const row = h(
    'button',
    { class: 'ui-agent', type: 'button' },
    avatar,
    h('span', { class: 'ui-agent__main' }, h('span', { class: 'ui-agent__top' }, name, chip, since, role), task, activity),
    dot,
  );
  row.dataset.id = agent.id;
  row.addEventListener('click', () => onPick(row.dataset.id!));
  refs.set(row, { avatar, name, chip, role, dot, activity, task, since, size });
  return row;
}

/** Avatar, name, account chip and role badge. */
function updateIdentity({ row, refs: parts, agent, account }: RowUpdate): void {
  updateAvatar(parts.avatar, agent, parts.size);
  setStyleVar(row, '--acc', account?.color ?? 'var(--muted-foreground)');
  setText(parts.name, agent.name);
  updateAccountChip(parts.chip, account, agent.account, agent.provider);
  updateRoleBadge(parts.role, agent);
}

/** The session title line. */
function updateTask(parts: RowRefs, agent: AgentInfo): void {
  const title = agent.title?.trim() ?? '';
  setText(parts.task, title);
  setTitle(parts.task, title);
  setHidden(parts.task, !title);
}

/** Main agent idle for 1 min or more: the time shows in place of the "Principal" badge. */
function updateIdle({ refs: parts, agent, now }: RowUpdate): void {
  const idleFor = agent.kind === 'main' && agent.status === 'idle' && agent.statusSince ? now - agent.statusSince : 0;
  const showIdle = idleFor >= IDLE_SHOWN_AFTER_MS;
  setText(parts.since, showIdle ? tr('ocioso {0}', [formatDuration(idleFor)]) : '');
  setTitle(parts.since, showIdle ? tr('Ocioso há {0}', [formatDuration(idleFor)]) : '');
  setHidden(parts.since, !showIdle);
  setHidden(parts.role, showIdle);
}

/** What the agent is doing, for screen readers: the shell wait with its time in minutes, or the activity text. */
function describeDoing(agent: AgentInfo, wait: ShellWait | null, asking: AgentInfo['activity'], now: number): string | undefined {
  if (wait) return tr('{0}, há {1}', [shellLine(wait, now).label, formatDuration(now - wait.since)]);
  return (asking ?? agent.activity)?.text;
}

/** Accessible label of the row: name, kind, account, status and what it is doing. */
function rowLabel(
  agent: AgentInfo,
  account: AccountInfo | undefined,
  status: Parameters<typeof statusLabel>[0],
  doing: string | undefined,
): string {
  const kind = agent.kind === 'main' ? tr('agente principal') : tr('subagente {0}', [agent.role]);
  const provider = agent.provider === 'codex' ? ' (Codex)' : '';
  return `${agent.name}, ${kind}, ${account?.name ?? agent.account}${provider}, ${statusLabel(status)}${doing ? `: ${doing}` : ''}`;
}

/**
 * Status dot, activity line, selection and accessible label. Waiting for a shell (or stuck on a long command) shows an
 * hourglass on the dot and the stopwatch on the activity line; a finished turn with a question waiting shows the question
 * instead of its last step.
 */
function updateStatusAndActivity(update: RowUpdate, selected: boolean, agents: readonly AgentInfo[]): void {
  const { row, refs: parts, agent, account, now } = update;
  const wait = shellWaitIn(agent, agents, now);
  const status = wait ? 'shell' : agent.status;
  updateStatusDot(parts.dot, status);
  const asking = wait ? undefined : replyActivity(agent);
  if (wait) updateShellActivityLine(parts.activity, wait, now);
  else updateActivityLine(parts.activity, asking ?? agent.activity, activityFallback(agent));
  setVariant(row, 'is-', status);
  row.classList.toggle('is-selected', selected);
  setAttr(row, 'aria-current', selected ? 'true' : null);
  // For screen readers, the time in minutes (the stopwatch would change the label every second).
  setAttr(row, 'aria-label', rowLabel(agent, account, status, describeDoing(agent, wait, asking, now)));
}

/**
 * `now` = server clock (shell stopwatch and threshold of long foreground commands);
 * `agents` = office agents (shells a subagent left running count for the main agent).
 */
// quality-allow: positional signature kept; the callers (sidebar, drawer, tests) live in files owned elsewhere
export function updateAgentRow(
  row: HTMLElement,
  agent: AgentInfo,
  account: AccountInfo | undefined,
  selected: boolean,
  now: number,
  agents: readonly AgentInfo[] = [],
): void {
  const parts = refs.get(row);
  if (!parts) return;
  row.dataset.id = agent.id;
  const update: RowUpdate = { row, refs: parts, agent, account, now };
  updateIdentity(update);
  updateTask(parts, agent);
  updateIdle(update);
  updateStatusAndActivity(update, selected, agents);
}
