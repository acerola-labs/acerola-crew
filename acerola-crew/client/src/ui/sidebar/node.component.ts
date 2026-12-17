// An agent in the sidebar list: the row, the terminal shortcut under it and the sub-agents.
import type { AgentInfo } from '../../../../shared/types.type';
import type { UiContext } from '../context.type';
import { h, KeyedList, setAttr, setHidden, setStyleVar, setText, setTitle } from '../dom.component';
import { plural } from '../format.module';
import { ICONS } from '../icons/icons.module';
import { subLevels, type AgentNode } from '../model.module';
import { createAgentRow, updateAgentRow } from '../rows.component';
import type { SidebarReorder } from './part-drag.module';
import { tr } from '../../../../shared/i18n.module';

interface NodeRefs {
  row: HTMLButtonElement;
  /** Shortcut to the agent's terminal window. */
  term: HTMLButtonElement;
  /** Row + shortcut: draggable to reorder the agents of the room. */
  head: HTMLElement;
  subsWrap: HTMLElement;
  subsCaption: HTMLElement;
  subs: KeyedList<AgentInfo>;
  /** Indent level of each sub (1 = direct child of the main one). */
  levels: ReadonlyMap<string, number>;
}

/** Caption of the sub-agents block: how many there are, and how many of them are shown. */
function subsCaptionText(shown: number, total: number): string {
  const all = plural(total, tr('subagente'), tr('subagentes'));
  return shown === total ? all : tr('{0} de {1}', [shown, all]);
}

/** Builds and updates the list items of the agents (main agent + its sub-agents) of the sidebar. */
export class AgentNodes {
  private refs = new WeakMap<HTMLElement, NodeRefs>();

  constructor(
    private ctx: UiContext,
    private reorder: SidebarReorder,
  ) {}

  create(node: AgentNode): HTMLElement {
    const row = createAgentRow(node.agent, (id) => this.pick(id));
    const subsCaption = h('span', { class: 'ui-subs__caption' });
    const subsList = h('ul', { class: 'ui-subs__list' });
    const subsWrap = h('div', { class: 'ui-subs', hidden: true }, subsCaption, subsList);
    const term = this.createTerminalButton(row);
    const head = h('div', { class: 'ui-node__head' }, row, term);
    this.reorder.wireAgent(head);
    const item = h('li', { class: 'ui-node' }, head, subsWrap);
    const subs = new KeyedList<AgentInfo>(subsList, {
      key: (agent) => agent.id,
      create: (agent) =>
        h(
          'li',
          { class: 'ui-subs__item' },
          createAgentRow(agent, (id) => this.pick(id), 'sm'),
        ),
      update: (subItem, agent) => {
        this.updateRow(subItem.firstElementChild as HTMLElement, agent);
        setStyleVar(subItem, '--ui-sub-level', String(this.refs.get(item)?.levels.get(agent.id) ?? 1));
      },
    });
    this.refs.set(item, { row, head, term, subsWrap, subsCaption, subs, levels: new Map() });
    return item;
  }

  /** Bottom strip of the card, sibling of the row (a button inside a button is not valid): opens the agent's terminal and stays lit while it is open. */
  private createTerminalButton(row: HTMLElement): HTMLButtonElement {
    const term = h('button', { class: 'ui-node__term', type: 'button' });
    term.innerHTML = ICONS.terminal;
    term.append(h('span', { class: 'ui-node__term-label' }));
    term.addEventListener('click', (event) => {
      event.stopPropagation();
      const id = row.dataset.id;
      if (id) this.ctx.terminals?.toggle(id, term);
    });
    return term;
  }

  update(item: HTMLElement, node: AgentNode): void {
    const refs = this.refs.get(item)!;
    this.updateRow(refs.row, node.agent);
    refs.head.dataset.id = node.agent.id;
    refs.head.dataset.room = node.agent.roomId;
    this.updateTerminalButton(refs.term, node.agent);
    const hasSubs = node.subTotal > 0;
    setHidden(refs.subsWrap, !hasSubs);
    if (hasSubs) setText(refs.subsCaption, subsCaptionText(node.subs.length, node.subTotal));
    refs.levels = subLevels(node.subs);
    refs.subs.sync(node.subs);
  }

  private updateTerminalButton(term: HTMLButtonElement, agent: AgentInfo): void {
    const router = this.ctx.terminals;
    const canOpen = !!router?.available && agent.status !== 'offline';
    setHidden(term, !canOpen);
    if (!canOpen || !router) return;
    const open = router.openAgentId === agent.id;
    const live = router.interactive(agent.id);
    term.classList.toggle('is-on', open);
    term.classList.toggle('is-live', live);
    const kind = live ? tr('interativo') : tr('ao vivo');
    setText(term.querySelector('.ui-node__term-label')!, open ? tr('Fechar terminal') : tr('Abrir terminal'));
    setTitle(term, open ? tr('Fechar o terminal') : tr('Abrir o terminal de {0} ({1})', [agent.name, kind]));
    setAttr(term, 'aria-label', open ? tr('Fechar o terminal de {0}', [agent.name]) : tr('Abrir o terminal de {0}', [agent.name]));
  }

  private updateRow(row: HTMLElement, agent: AgentInfo): void {
    const selection = this.ctx.selection();
    updateAgentRow(
      row,
      agent,
      this.ctx.account(agent.account),
      selection?.type === 'agent' && selection.id === agent.id,
      this.ctx.now(),
      this.ctx.store.snapshot?.agents,
    );
  }

  private pick(id: string): void {
    this.ctx.select({ type: 'agent', id }, { focus: true });
    // With a terminal open, clicking another agent switches the terminal to that one.
    const terminals = this.ctx.terminals;
    if (terminals && terminals.openAgentId !== null && terminals.openAgentId !== id && this.ctx.agent(id)) terminals.open(id);
    if (this.ctx.isNarrow()) this.ctx.togglePanel('sidebar', false);
  }
}
