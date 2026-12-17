// Task and team sections of the agent view: the task list with progress, the subagents (or the responsible main agent)
// and, for a Codex subagent that spawned others, its own children.
import type { AgentInfo, TaskItem } from '../../../../shared/types.type';
import type { UiContext } from '../context.type';
import { section } from './parts.component';
import { h, KeyedList, setHidden, setText } from '../dom.component';
import { plural } from '../format.module';
import { subagentsOf, taskProgress } from '../model.module';
import { createAgentRow, updateAgentRow } from '../rows.component';
import { createProgress, createTaskItem, updateProgress, updateTaskItem } from '../widgets.component';
import { tr } from '../../../../shared/i18n.module';

/** A list of agent rows that selects the agent on click. */
function agentRowList(ctx: UiContext, container: HTMLElement): KeyedList<AgentInfo> {
  return new KeyedList<AgentInfo>(container, {
    key: (agent) => agent.id,
    create: (agent) => createAgentRow(agent, (id) => ctx.select({ type: 'agent', id }, { focus: true }), 'sm'),
    update: (row, agent) => updateAgentRow(row, agent, ctx.account(agent.account), false, ctx.now(), ctx.store.snapshot?.agents),
  });
}

/** The "Tasks" section. */
export class TasksSection {
  /** The section element. */
  readonly el: HTMLElement;
  private readonly section: ReturnType<typeof section>;
  private readonly bar = createProgress(tr('Progresso das tarefas'));
  private readonly tasks: KeyedList<TaskItem>;

  constructor() {
    const list = h('ul', { class: 'ui-tasks' });
    this.section = section(tr('Tarefas'), this.bar, list);
    this.el = this.section.el;
    this.tasks = new KeyedList<TaskItem>(list, {
      key: (task) => task.id,
      create: createTaskItem,
      update: (item, task) => updateTaskItem(item, task),
    });
  }

  /** Forgets the listed tasks (another agent was selected). */
  clear(): void {
    this.tasks.clear();
  }

  /** Redraws the tasks and their progress. */
  render(agent: AgentInfo): void {
    const progress = taskProgress(agent.tasks);
    setHidden(this.el, agent.tasks.length === 0);
    updateProgress(this.bar, progress.completed, progress.total, progress.inProgress);
    setText(this.section.extra, `${progress.completed}/${progress.total}`);
    this.tasks.sync(agent.tasks);
  }
}

/** The team: subagents (main agent) or the responsible one (subagent), plus the children of a Codex subagent. */
export class TeamSection {
  /** The sections the view places, in order: the team and the children. */
  readonly nodes: HTMLElement[];
  private readonly team: ReturnType<typeof section>;
  private readonly empty = h('p', { class: 'ui-muted ui-small', text: tr('Nenhum subagente no momento.') });
  private readonly members: KeyedList<AgentInfo>;
  /** Subagents of a Codex subagent (the main agent's grandchild); hidden when there are none. */
  private readonly childrenSection: ReturnType<typeof section>;
  private readonly children: KeyedList<AgentInfo>;

  constructor(private readonly ctx: UiContext) {
    const teamList = h('div', { class: 'ui-team' });
    this.team = section(tr('Subagentes'), teamList, this.empty);
    this.members = agentRowList(ctx, teamList);
    const childList = h('div', { class: 'ui-team' });
    this.childrenSection = section(tr('Subagentes'), childList);
    this.children = agentRowList(ctx, childList);
    this.nodes = [this.team.el, this.childrenSection.el];
  }

  /** Forgets the listed members (another agent was selected). */
  clear(): void {
    this.members.clear();
  }

  /** Redraws the team for the agent. */
  render(agent: AgentInfo): void {
    const subagents = subagentsOf(agent, this.ctx.store.snapshot?.agents ?? []);
    if (agent.kind === 'main') this.renderMain(agent, subagents);
    else this.renderSub(agent, subagents);
  }

  private renderMain(agent: AgentInfo, subagents: AgentInfo[]): void {
    setHidden(this.childrenSection.el, true);
    setText(this.team.title, tr('Subagentes'));
    setText(this.team.extra, subagents.length ? String(subagents.length) : '');
    setText(
      this.empty,
      agent.stats.subagents
        ? tr('Nenhum ativo agora ({0} nesta sessão).', [plural(agent.stats.subagents, tr('disparado'), tr('disparados'))])
        : tr('Nenhum subagente disparado ainda.'),
    );
    setHidden(this.empty, subagents.length > 0);
    this.members.sync(subagents);
  }

  private renderSub(agent: AgentInfo, subagents: AgentInfo[]): void {
    const parent = agent.parentId ? this.ctx.agent(agent.parentId) : undefined;
    setText(this.team.title, tr('Responsável'));
    setText(this.team.extra, '');
    setText(this.empty, tr('O agente principal já não está no escritório.'));
    setHidden(this.empty, !!parent);
    this.members.sync(parent ? [parent] : []);
    setHidden(this.childrenSection.el, subagents.length === 0);
    setText(this.childrenSection.extra, subagents.length ? String(subagents.length) : '');
    this.children.sync(subagents);
  }
}
