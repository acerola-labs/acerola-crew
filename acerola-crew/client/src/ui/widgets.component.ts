// Visual pieces reused by the panels: account chip (and the "Codex" tag), status dot, role badge, progress bar, task list
// item and activity line.
import type { AccountInfo, Activity, AgentInfo, AgentStatus, Provider, TaskItem } from '../../../shared/types.type';
import { h, setAttr, setHidden, setStyleVar, setText, setTitle, setVariant } from './dom.component';
import { shellDoneKind, shellLine, shellStage, statusLabel, type ShellWait } from './model.module';
import { accountChipLabel, accountProvider, fallbackShort, showsProviderTag } from './provider.module';
import { engineName } from '../../../shared/engines.module';
import { tr } from '../../../shared/i18n.module';

/**
 * Square chip with the account's short letter ("C", "D") in the account color. Codex account: the chip is hollow (dark
 * background, border and letter in the account color, stepped corners): `data-provider="codex"`.
 */
export function createAccountChip(size: 'sm' | 'md' | 'lg' = 'sm'): HTMLElement {
  return h('span', { class: `ui-acc-chip ui-acc-chip--${size}` });
}

/** Fills an account chip; `provider` is a hint for when the account is not in the snapshot (e.g. a history session says which tool it is from). */
export function updateAccountChip(chip: HTMLElement, account: AccountInfo | undefined, fallbackId = '', provider?: Provider): void {
  const resolved = accountProvider(account, fallbackId, provider);
  setText(chip, account?.short ?? fallbackShort(fallbackId, resolved));
  setStyleVar(chip, '--acc', account?.color ?? 'var(--muted-foreground)');
  setAttr(chip, 'data-provider', resolved === 'codex' ? 'codex' : null);
  const label = accountChipLabel(account, fallbackId, resolved);
  setTitle(chip, label);
  setAttr(chip, 'aria-label', label);
}

/** Text tag "Codex" next to the account name (where there is room: drawer, terminal, usage card, tip). */
export function createProviderTag(extra = ''): HTMLElement {
  return h('span', {
    class: `ui-prov${extra ? ` ${extra}` : ''}`,
    text: engineName('codex'),
    hidden: true,
    title: tr('Agente do Codex (OpenAI)'),
  });
}

/** Shows the tag only for Codex (and not when the account name already says "Codex"). */
export function updateProviderTag(tag: HTMLElement, provider: Provider, accountName = ''): void {
  setText(tag, engineName(provider));
  setHidden(tag, !showsProviderTag(provider, accountName));
}

/** Little status square (pixel), pulsing when it needs you. */
export function createStatusDot(): HTMLElement {
  return h('span', { class: 'ui-status-dot', role: 'img' });
}

/** Sets the status of a status dot (variant class, label and tooltip). */
export function updateStatusDot(dot: HTMLElement, status: AgentStatus): void {
  setVariant(dot, 'is-', status);
  const label = statusLabel(status);
  setAttr(dot, 'aria-label', label);
  setTitle(dot, label);
}

/** Empty badge that says whether an agent is the main one or a sub-agent. */
export function createRoleBadge(): HTMLElement {
  return h('span', { class: 'ui-role' });
}

/** Fills the role badge: "Principal" or the sub-agent type. */
export function updateRoleBadge(badge: HTMLElement, agent: Pick<AgentInfo, 'kind' | 'role' | 'background'>): void {
  const isMain = agent.kind === 'main';
  setText(badge, isMain ? tr('Principal') : agent.role || tr('Subagente'));
  setVariant(badge, 'ui-role--', agent.kind);
  setTitle(
    badge,
    isMain ? tr('Agente principal') : tr('Subagente: {0}{1}', [agent.role, agent.background ? tr(' (em segundo plano)') : '']),
  );
}

/** Thin progress bar (empty until `updateProgress` fills it). */
export function createProgress(label: string): HTMLElement {
  const bar = h('span', {
    class: 'ui-progress',
    role: 'progressbar',
    attrs: { 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': 100 },
  });
  bar.append(h('span', { class: 'ui-progress__fill' }));
  return bar;
}

/** Sets the progress: `done` of `total` finished, plus `partial` in progress (shown as a lighter fill). */
export function updateProgress(bar: HTMLElement, done: number, total: number, partial = 0): void {
  const percent = total > 0 ? Math.round((done / total) * 100) : 0;
  const partialPercent = total > 0 ? Math.round(((done + partial) / total) * 100) : 0;
  setStyleVar(bar, '--p', `${percent}%`);
  setStyleVar(bar, '--pp', `${partialPercent}%`);
  setAttr(bar, 'aria-valuenow', String(percent));
  setAttr(bar, 'aria-valuetext', `${done} de ${total}`);
  bar.classList.toggle('is-complete', total > 0 && done === total);
}

const TASK_MARK: Record<TaskItem['status'], string> = { completed: '✓', in_progress: '◐', pending: '○' };
const TASK_STATE: Record<TaskItem['status'], string> = { completed: tr('concluída'), in_progress: tr('em andamento'), pending: 'pendente' };

/** Empty task list item ("✓ Rodar os testes"); `updateTaskItem` fills it. */
export function createTaskItem(): HTMLElement {
  return h(
    'li',
    { class: 'ui-task' },
    h('span', { class: 'ui-task__mark', attrs: { 'aria-hidden': 'true' } }),
    h('span', { class: 'ui-task__text' }),
    h('span', { class: 'ui-task__owner' }),
  );
}

/** Fills a task item; `owner` is the name of whoever owns it (room task list). */
export function updateTaskItem(item: HTMLElement, task: TaskItem, owner?: string): void {
  const [mark, text, ownerElement] = item.children as unknown as HTMLElement[];
  setText(mark, TASK_MARK[task.status]);
  setText(text, task.status === 'in_progress' && task.activeForm ? task.activeForm : task.title);
  setText(ownerElement, owner ?? '');
  setHidden(ownerElement, !owner);
  setVariant(item, 'is-', task.status);
  setAttr(item, 'aria-label', `${task.title}: ${TASK_STATE[task.status]}`);
}

/**
 * "Icon + text" activity line, with ellipsis. It also has a timer and an "×N" counter (hidden outside the shell wait), so
 * that the time is never cut off by the ellipsis of the text.
 */
export function createActivityLine(): HTMLElement {
  const line = h('span', { class: 'ui-activity' });
  line.append(
    h('span', { class: 'ui-activity__icon', attrs: { 'aria-hidden': 'true' } }),
    h('span', { class: 'ui-activity__text' }),
    h('span', { class: 'ui-activity__time', hidden: true }),
    h('span', { class: 'ui-activity__count', hidden: true }),
  );
  return line;
}

type ActivityParts = [HTMLElement, HTMLElement, HTMLElement, HTMLElement];

function activityParts(line: HTMLElement): ActivityParts {
  return line.children as unknown as ActivityParts;
}

/** Fills an activity line with an activity (or the fallback text when there is none). */
export function updateActivityLine(line: HTMLElement, activity: Activity | undefined, fallback = tr('Sem atividade ainda')): void {
  const [icon, text, time, count] = activityParts(line);
  setText(icon, activity?.icon ?? '·');
  setText(text, activity?.text ?? fallback);
  setHidden(time, true);
  setHidden(count, true);
  line.classList.remove('is-shell');
  line.classList.toggle('is-error', !!activity?.error);
  // End of a shell (✅/❌ from the server): its own highlight, so it does not get lost among the other activities.
  const done = shellDoneKind(activity);
  line.classList.toggle('is-shell-ok', done === 'ok');
  line.classList.toggle('is-shell-fail', done === 'fail');
  setTitle(line, activity ? (activity.detail ? `${activity.text}\n${activity.detail}` : activity.text) : fallback);
}

/** Same line for whoever waits for a shell: "⏳ <label> · 12:31 ×2", with the time running. */
export function updateShellActivityLine(line: HTMLElement, wait: ShellWait, now: number): void {
  const [icon, text, time, count] = activityParts(line);
  const shell = shellLine(wait, now);
  setText(icon, '⏳');
  setText(text, shell.label);
  setText(time, shell.time);
  setHidden(time, false);
  setText(count, shell.count);
  setHidden(count, !shell.count);
  line.classList.add('is-shell');
  line.classList.remove('is-error', 'is-shell-ok', 'is-shell-fail');
  const stage = shellStage(now - wait.since);
  const main = wait.main;
  setTitle(
    line,
    [shell.text, main?.command && main.command !== main.label ? main.command : '', `${stage.emoji} ${stage.text}`]
      .filter(Boolean)
      .join('\n'),
  );
}

/** Product name as a sign (Titan One: it is the brand, never a control). */
export function wordmark(cls = 'ui-brand__name'): HTMLElement {
  return h('span', { class: `${cls} ui-wordmark`, attrs: { 'aria-label': 'Acerola Crew' } }, 'Acerola ', h('b', {}, 'Crew'));
}
