// Tabs of the terminal window: the main agents present in the same project (room) as the open agent.
// Clicking a tab switches the window to that agent's terminal (interactive or live). Dragging a tab changes the order
// (the same as the side list; see ui/agentorder.util.ts). Beside the name, the start of what the agent is doing; the X
// ends the session (it asks for a second click) and only shows with the interactive terminal on.
import type { AgentInfo } from '../../../shared/types.type';
import { ConfirmTimer } from './confirm-timer.module';
import type { UiContext } from './context.type';
import { moveAgent, orderAgents } from './agentorder.util';
import { h, KeyedList, setAttr, setHidden, setText, setTitle } from './dom.component';
import { activityFallback } from './model.module';
import { ptyControllable, stopAgent } from './ptyapi.module';
import { TabDragger, type TabMove } from './termtabs-drag.component';
import { createStatusDot, updateStatusDot } from './widgets.component';
import { tr } from '../../../shared/i18n.module';

/** How long the X keeps asking for confirmation. */
const CONFIRM_MS = 3000;

/** Index of each part among the children of a tab button. */
const PART = { dot: 0, name: 1, doing: 2, live: 3, close: 4 } as const;

/** What to show beside the name: the activity of who works or waits; the conversation title of who is idle. */
function doingOf(agent: AgentInfo): string {
  if (agent.status === 'working' || agent.status === 'waiting') return agent.activity?.text ?? activityFallback(agent);
  return agent.title ?? '';
}

/** Tooltip of a tab: name, conversation title, current activity and whether it is interactive. */
function tabTitle(agent: AgentInfo, doing: string, live: boolean): string {
  const title = agent.title ? ` · ${agent.title}` : '';
  const activity = doing && doing !== agent.title ? `\n${doing}` : '';
  return `${agent.name}${title}${activity}${live ? tr(' (interativo)') : ''}`;
}

/** The main agents of the same project as `agent`, in the order the user chose. */
function peersOf(ctx: UiContext, agent: AgentInfo | undefined): AgentInfo[] {
  if (!agent) return [];
  const peers = (ctx.store.snapshot?.agents ?? [])
    .filter((peer) => peer.kind === 'main' && peer.roomId === agent.roomId && peer.status !== 'offline' && !peer.id.startsWith('demo:'))
    .sort((first, second) => first.startedAt - second.startedAt || first.id.localeCompare(second.id));
  return orderAgents(agent.roomId, peers, (peer) => peer.sessionId);
}

/** The tab strip of the window. */
export class TermTabs {
  readonly el: HTMLElement;
  private list: KeyedList<AgentInfo>;
  private current: string | null = null;
  private roomId: string | null = null;
  private peers: AgentInfo[] = [];
  /** Tab whose X waits for the second click. */
  private confirm = new ConfirmTimer<string>();
  private dragger: TabDragger;

  constructor(private ctx: UiContext) {
    this.el = h('div', {
      class: 'ui-ttabs',
      role: 'tablist',
      hidden: true,
      attrs: { 'aria-label': tr('Agentes do projeto (arraste para reordenar)') },
    });
    this.dragger = new TabDragger(this.el, (move) => this.move(move));
    this.list = new KeyedList<AgentInfo>(this.el, {
      animate: false,
      key: (agent) => agent.id,
      create: (agent) => this.createTab(agent),
      update: (tab, agent) => this.updateTab(tab, agent),
    });
  }

  /** `agentId` = agent open in the window (null = history session or none). */
  render(agentId: string | null): void {
    this.current = agentId;
    const agent = agentId ? this.ctx.agent(agentId) : undefined;
    this.roomId = agent?.roomId ?? null;
    this.peers = peersOf(this.ctx, agent);
    // A single tab does not help: it goes away.
    setHidden(this.el, this.peers.length < 2);
    this.list.sync(this.peers.length < 2 ? [] : this.peers);
  }

  private createTab(agent: AgentInfo): HTMLElement {
    const tab = h(
      'button',
      { class: 'ui-ttab', type: 'button', role: 'tab', attrs: { draggable: 'true' } },
      createStatusDot(),
      h('span', { class: 'ui-ttab__name' }),
      h('span', { class: 'ui-ttab__doing' }),
      h('span', { class: 'ui-ttab__live', text: '›_', hidden: true }),
      // Inside the tab button: a span (a button inside a button is invalid); the keyboard uses Delete on the tab.
      h('span', { class: 'ui-ttab__close', role: 'button', attrs: { 'aria-label': tr('Encerrar esta sessão') }, text: '×' }),
    );
    const close = tab.children[PART.close] as HTMLElement;
    close.addEventListener('click', (event) => {
      event.stopPropagation();
      this.closeTab(tab.dataset.id!);
    });
    close.addEventListener('pointerdown', (event) => event.stopPropagation());
    tab.addEventListener('keydown', (event) => {
      if (event.key !== 'Delete') return;
      event.preventDefault();
      this.closeTab(tab.dataset.id!);
    });
    tab.dataset.id = agent.id;
    tab.addEventListener('click', () => {
      const id = tab.dataset.id!;
      if (id !== this.current) this.ctx.terminals?.open(id);
    });
    this.dragger.wire(tab);
    return tab;
  }

  private updateTab(tab: HTMLElement, agent: AgentInfo): void {
    tab.dataset.id = agent.id;
    updateStatusDot(tab.children[PART.dot] as HTMLElement, agent.status);
    setText(tab.children[PART.name] as HTMLElement, agent.name);
    const doing = doingOf(agent);
    setText(tab.children[PART.doing] as HTMLElement, doing);
    setHidden(tab.children[PART.doing] as HTMLElement, !doing);
    const live = !!this.ctx.terminals?.interactive(agent.id);
    setHidden(tab.children[PART.live] as HTMLElement, !live);
    this.updateCloseButton(tab.children[PART.close] as HTMLElement, agent);
    const selected = agent.id === this.current;
    tab.classList.toggle('is-on', selected);
    setAttr(tab, 'aria-selected', String(selected));
    setTitle(tab, tabTitle(agent, doing, live));
  }

  private updateCloseButton(close: HTMLElement, agent: AgentInfo): void {
    const asking = this.confirm.value === agent.id;
    setHidden(close, !this.ctx.terminals?.interactiveEnabled || !ptyControllable(agent));
    close.classList.toggle('is-confirm', asking);
    setText(close, asking ? tr('encerrar?') : '×');
    setTitle(close, asking ? tr('Clique de novo para encerrar a sessão (a conversa fica salva)') : tr('Encerrar esta sessão'));
  }

  /** X of the tab: the first click asks for confirmation; the second ends the session (here or in another terminal). */
  private closeTab(id: string): void {
    if (!this.ctx.terminals?.interactiveEnabled || !ptyControllable(this.ctx.agent(id))) return;
    if (this.confirm.value !== id) {
      this.confirm.arm(id, CONFIRM_MS, () => this.ctx.invalidate());
      this.ctx.invalidate();
      return;
    }
    this.confirm.reset();
    const name = this.ctx.agent(id)?.name ?? tr('Sessão');
    stopAgent(id)
      .then(() => this.ctx.announce(tr('{0}: sessão encerrada.', [name])))
      .catch((err: Error) => this.ctx.announce(tr('Não deu para encerrar: {0}', [err.message])))
      .finally(() => this.ctx.invalidate());
    if (id === this.current) this.openNeighbor(id);
  }

  /** It was the open tab: move on to the neighbor. */
  private openNeighbor(id: string): void {
    const index = this.peers.findIndex((agent) => agent.id === id);
    const next = this.peers[index + 1] ?? this.peers[index - 1];
    if (next) this.ctx.terminals?.open(next.id);
  }

  /** Puts `from` before (or behind) `to` and saves the project's order. */
  private move(request: TabMove): void {
    if (!this.roomId) return;
    const moved = moveAgent(
      this.roomId,
      this.peers,
      (agent) => agent.id,
      (agent) => agent.sessionId,
      request.from,
      request.to,
      request.after,
    );
    if (moved) this.ctx.invalidate();
  }
}
