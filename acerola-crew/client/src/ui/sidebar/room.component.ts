// A room in the sidebar list: the header (name, count, accounts, path, task progress) and the agents under it.
import type { AccountInfo } from '../../../../shared/types.type';
import { roomTheme } from '../../art/art.module';
import type { UiContext } from '../context.type';
import { orderAgents } from '../agentorder.util';
import { h, KeyedList, setAttr, setHidden, setStyleVar, setText, setTitle } from '../dom.component';
import { plural, shortPath } from '../format.module';
import type { AgentNode, RoomGroup } from '../model.module';
import type { AgentNodes } from './node.component';
import type { SidebarReorder } from './part-drag.module';
import { createAccountChip, createProgress, updateAccountChip, updateProgress } from '../widgets.component';
import { tr } from '../../../../shared/i18n.module';

/** Offset of the rename field from the header's left/bottom edge, in px. */
const RENAME_OFFSET = { x: 12, y: 4 };

interface RoomRefs {
  head: HTMLButtonElement;
  name: HTMLElement;
  count: HTMLElement;
  path: HTMLElement;
  accs: KeyedList<AccountInfo | string>;
  tasks: HTMLElement;
  tasksBar: HTMLElement;
  tasksText: HTMLElement;
  nodes: KeyedList<AgentNode>;
}

/** Parts of the header the room keeps to update it later. */
type HeadParts = Pick<RoomRefs, 'head' | 'name' | 'count' | 'path' | 'tasks' | 'tasksBar' | 'tasksText'> & { accsEl: HTMLElement };

/** Builds and updates the list items of the rooms of the sidebar. */
export class RoomItems {
  private refs = new WeakMap<HTMLElement, RoomRefs>();

  constructor(
    private ctx: UiContext,
    private reorder: SidebarReorder,
    private agents: AgentNodes,
  ) {}

  create(group: RoomGroup): HTMLElement {
    const parts = this.createHead(group);
    const agentsEl = h('ul', { class: 'ui-nodes' });
    const section = h('section', { class: 'ui-room', role: 'listitem' }, parts.head, agentsEl);
    const accs = new KeyedList<AccountInfo | string>(parts.accsEl, {
      animate: false,
      key: (account) => (typeof account === 'string' ? account : account.id),
      create: () => createAccountChip('sm'),
      update: (chip, account) =>
        typeof account === 'string' ? updateAccountChip(chip, undefined, account) : updateAccountChip(chip, account),
    });
    const nodes = new KeyedList<AgentNode>(agentsEl, {
      key: (node) => node.agent.id,
      create: (node) => this.agents.create(node),
      update: (item, node) => this.agents.update(item, node),
    });
    const { head, name, count, path, tasks, tasksBar, tasksText } = parts;
    this.refs.set(section, { head, name, count, path, accs, tasks, tasksBar, tasksText, nodes });
    return section;
  }

  private createHead(group: RoomGroup): HeadParts {
    const name = h('span', { class: 'ui-room__name' });
    const count = h('span', { class: 'ui-room__count' });
    const accsEl = h('span', { class: 'ui-room__accs' });
    const path = h('span', { class: 'ui-room__path' });
    const tasksBar = createProgress(tr('Progresso das tarefas da sala'));
    const tasksText = h('span', { class: 'ui-room__tasks-text' });
    const tasks = h('span', { class: 'ui-room__tasks' }, tasksBar, tasksText);
    const swatch = h('span', { class: 'ui-room__swatch', attrs: { 'aria-hidden': 'true' } });
    const head = h(
      'button',
      { class: 'ui-room__head', type: 'button' },
      swatch,
      h('span', { class: 'ui-room__line' }, name, count, accsEl),
      path,
      tasks,
    );
    head.addEventListener('click', () => this.ctx.select({ type: 'room', id: group.room.id }, { focus: true }));
    this.reorder.wireRoom(head, group.room.id);
    // Right click: rename the room (ui/rename.ts).
    head.addEventListener('contextmenu', (event) => {
      if (!this.ctx.renameRoom) return;
      event.preventDefault();
      const box = head.getBoundingClientRect();
      this.ctx.renameRoom(group.room.id, { x: box.left + RENAME_OFFSET.x, y: box.bottom + RENAME_OFFSET.y });
    });
    try {
      setStyleVar(head, '--room', roomTheme(group.room.seed).accent);
    } catch {
      // No theme: keeps the default color from the CSS.
    }
    return { head, name, count, path, tasks, tasksBar, tasksText, accsEl };
  }

  update(section: HTMLElement, group: RoomGroup): void {
    const refs = this.refs.get(section)!;
    const selection = this.ctx.selection();
    const present = group.agents.filter((agent) => agent.status !== 'offline').length;
    setText(refs.name, group.room.name);
    setText(refs.head.firstElementChild!, [...group.room.name.trim()][0]?.toUpperCase() ?? '');
    setText(refs.count, String(present));
    setTitle(refs.count, plural(present, tr('agente'), tr('agentes')));
    setText(refs.path, shortPath(group.room.path));
    setTitle(refs.head, tr('{0}\nClique para ver a sala', [group.room.path]));
    setAttr(refs.head, 'aria-label', tr('Sala {0}, {1}', [group.room.name, plural(present, tr('agente'), tr('agentes'))]));
    refs.accs.sync(group.accounts.map((id) => this.ctx.account(id) ?? id));
    const selected = selection?.type === 'room' && selection.id === group.room.id;
    refs.head.classList.toggle('is-selected', selected);
    setAttr(refs.head, 'aria-current', selected ? 'true' : null);
    section.classList.toggle('is-empty', present === 0);
    this.updateTasks(refs, group);
    // Order chosen by the user (dragging the rows), saved in the browser.
    const ordered = orderAgents(group.room.id, group.nodes, (node) => node.agent.sessionId);
    this.reorder.setShownAgents(group.room.id, ordered);
    refs.nodes.sync(ordered);
  }

  private updateTasks(refs: RoomRefs, group: RoomGroup): void {
    const tasks = group.tasks;
    setHidden(refs.tasks, tasks.total === 0);
    if (tasks.total === 0) return;
    updateProgress(refs.tasksBar, tasks.completed, tasks.total, tasks.inProgress);
    setText(refs.tasksText, tr('{0}/{1} tarefas', [tasks.completed, tasks.total]));
  }
}
