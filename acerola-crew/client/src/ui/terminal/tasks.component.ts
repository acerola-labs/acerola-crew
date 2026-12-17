// The task list at the bottom of the terminal: the agent's tasks (the same as the drawer), collapsible, with progress.
import type { AgentInfo, TaskItem } from '../../../../shared/types.type';
import type { UiContext } from '../context.type';
import { h, KeyedList, setHidden, setText, setTitle } from '../dom.component';
import { currentTaskText } from './footer.module';
import { taskProgress } from '../model.module';
import { createProgress, createTaskItem, updateProgress, updateTaskItem } from '../widgets.component';
import { tr } from '../../../../shared/i18n.module';

/** The collapsible task list of the live agent (remembered open or shut in prefs.termTasksOpen). */
export class TerminalTasks {
  /** The <details> element (hidden when there are no tasks). */
  readonly el: HTMLDetailsElement;
  private count: HTMLElement;
  private now: HTMLElement;
  private bar: HTMLElement;
  private list: KeyedList<TaskItem>;

  constructor(private ctx: UiContext) {
    this.count = h('span', { class: 'ui-term__tasks-count' });
    this.bar = createProgress(tr('Progresso das tarefas'));
    this.now = h('span', { class: 'ui-term__tasks-now' });
    const items = h('ul', { class: 'ui-tasks ui-term__tasks-list' });
    this.list = new KeyedList<TaskItem>(items, {
      key: (task) => task.id,
      create: createTaskItem,
      update: (item, task) => updateTaskItem(item, task),
    });
    const head = h(
      'summary',
      { class: 'ui-term__tasks-head' },
      h('span', { class: 'ui-term__tasks-label', text: tr('Tarefas') }),
      this.count,
      this.bar,
      this.now,
    );
    this.el = h('details', { class: 'ui-term__tasks', hidden: true }, head, items);
    this.el.open = ctx.prefs.termTasksOpen;
    this.el.addEventListener('toggle', () => {
      if (this.el.open !== this.ctx.prefs.termTasksOpen) this.ctx.updatePrefs({ termTasksOpen: this.el.open });
    });
  }

  /** Task list of the live session only (the history carries no tasks). */
  render(agent: AgentInfo | null): void {
    const tasks = agent?.tasks ?? [];
    setHidden(this.el, tasks.length === 0);
    if (!tasks.length) {
      this.list.clear();
      return;
    }
    if (this.el.open !== this.ctx.prefs.termTasksOpen) this.el.open = this.ctx.prefs.termTasksOpen;
    const progress = taskProgress(tasks);
    setText(this.count, `${progress.completed}/${progress.total}`);
    setTitle(this.el, tr('{0} de {1} tarefas concluídas', [progress.completed, progress.total]));
    updateProgress(this.bar, progress.completed, progress.total, progress.inProgress);
    const current = currentTaskText(tasks);
    setText(this.now, current);
    setHidden(this.now, !current);
    this.list.sync(tasks);
  }
}
