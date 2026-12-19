// Interactive terminal: a floating window with Claude Code really running (pty on the server, xterm.js here).
// Unlike the live terminal (ui/terminal.component.ts, which shows the conversation), here you can type, answer and end.
// A session open in another terminal (e.g. Windows Terminal) opens first in the live terminal, with "Assumir daqui";
// this window only shows the "in another terminal" notice when the live terminal is off. The tabs switch between the
// agents of the same project; the two windows take turns in the same place.
// The keys do not leak to the office shortcuts (T, P, M, Esc...): Esc, for example, interrupts Claude.
// F6 toggles the focus between the terminal and the window bar; with the focus outside the terminal, Esc closes the
// window, and the focus goes back to whoever opened it.
// Closing the window does not end the session; "Encerrar" does.
import type { AgentInfo, PtyInfo } from '../../../shared/types.type';
import type { UiComponent, UiContext } from './context.type';
import { maximizeButton, Movable } from './movable.component';
import { closePty, createPty, stopAgent, takeoverAgent } from './ptyapi.module';
import type { PaneLink, PtyPane } from './ptypane.component';
import { PtyView, type WhoView } from './ptyview.component';
import { TermActions } from './termactions.component';
import { TermTabs } from './termtabs.component';
import { tr } from '../../../shared/i18n.module';

/** What the drawer and the shortcuts use of the interactive terminal. */
export interface PtyControl {
  /** Feature on (outside Docker, with node-pty and local access). */
  readonly enabled: boolean;
  /** Why it is off. */
  readonly reason: string;
  /** Interactive terminal running for this agent. */
  ptyOf(agentId: string): PtyInfo | undefined;
  /** Agent open in the window (with a pty or open in another terminal). */
  readonly agentId: string | null;
  readonly isOpen: boolean;
  /** Opens the window on the agent: its pty or, if the session runs in another terminal, the offer to take it over. */
  openAgent(agentId: string): void;
  close(): void;
  takeover(agentId: string): Promise<void>;
  newSession(cwd: string, account?: string): Promise<void>;
  stop(agentId: string): Promise<void>;
}

/** Last piece of a path (Windows or POSIX). */
function folderName(cwd: string): string {
  return cwd.split(/[\\/]/).filter(Boolean).pop() ?? cwd;
}

/** The interactive terminal window. */
export class PtyPanel implements UiComponent, PtyControl {
  readonly el: HTMLElement;
  /** Told when the window appears (the live terminal closes: the window is just one). */
  onShow: (() => void) | null = null;
  private pane: PtyPane | null = null;
  private loading: Promise<PtyPane> | null = null;
  private info: PtyInfo | null = null;
  /** Agent open in another terminal (no pty here), shown with "Assumir daqui". */
  private external: string | null = null;
  private view: PtyView;
  private actions: TermActions;
  private tabs: TermTabs;
  private movable: Movable;
  /** Agent to select when it shows up in the snapshot (a session just opened or taken over). */
  private pendingSelect: string | null = null;
  /** The open pty already showed up in the snapshot (if it disappears later, the server no longer has it: e.g. restarted). */
  private seen = false;
  private link: PaneLink = 'live';
  /** Who opened the window: gets the focus back on close. */
  private opener: HTMLElement | null = null;

  constructor(private ctx: UiContext) {
    this.actions = new TermActions(ctx, this, false, async () => {
      if (this.info) await closePty(this.info.id);
    });
    this.tabs = new TermTabs(ctx);
    const maximize = maximizeButton(
      () => this.movable,
      () => requestAnimationFrame(() => this.pane?.refit(true)),
    );
    this.view = new PtyView({ actions: this.actions, tabs: this.tabs, maximize, onClose: () => this.close() });
    this.el = this.view.el;
    // Keys typed in the terminal belong to Claude Code, not to the office shortcuts.
    this.el.addEventListener('keydown', (event) => this.onKeydown(event));
    this.movable = new Movable(this.el, this.view.bar, {
      key: 'crew.move.term',
      enabled: () => !ctx.isNarrow(),
      onMove: () => this.pane?.refit(true),
    });
    this.el.addEventListener('keyup', (event) => event.stopPropagation());
  }

  get enabled(): boolean {
    return !!this.ctx.store.snapshot?.meta.pty?.enabled && !this.ctx.store.replaying;
  }

  get reason(): string {
    if (this.ctx.store.replaying) return tr('Sem terminal no timelapse');
    return this.ctx.store.snapshot?.meta.pty?.reason ?? tr('Terminal interativo desligado');
  }

  get isOpen(): boolean {
    return this.info !== null || this.external !== null;
  }

  get agentId(): string | null {
    return this.info?.agentId ?? this.external;
  }

  ptyOf(agentId: string): PtyInfo | undefined {
    return this.ctx.store.snapshot?.ptys?.find((pty) => pty.agentId === agentId && pty.exitedAt === undefined);
  }

  openAgent(agentId: string): void {
    const pty = this.ptyOf(agentId);
    if (pty) return this.show(pty);
    this.pane?.detach();
    this.info = null;
    this.external = agentId;
    this.reveal();
    this.render();
    this.ctx.invalidate();
  }

  close(): void {
    if (!this.isOpen) return;
    const hadFocus = this.el.contains(document.activeElement) || document.activeElement === document.body;
    this.pane?.detach();
    this.info = null;
    this.external = null;
    this.el.hidden = true;
    const opener = this.opener;
    this.opener = null;
    if (hadFocus && opener?.isConnected) opener.focus({ preventScroll: true });
    this.ctx.invalidate();
  }

  async takeover(agentId: string): Promise<void> {
    const pty = await takeoverAgent(agentId);
    if (pty) this.show(pty, true);
  }

  async newSession(cwd: string, account?: string): Promise<void> {
    const pty = await createPty(cwd, account);
    if (pty) this.show(pty, true);
  }

  async stop(agentId: string): Promise<void> {
    await stopAgent(agentId);
    this.ctx.announce(tr('Sessão encerrada.'));
  }

  render(): void {
    if (this.external) return this.renderExternal(this.external);
    if (!this.info) return;
    const pty = this.syncWithSnapshot(this.info);
    const agent = this.ctx.agent(pty.info.agentId);
    this.selectPendingAgent(agent, pty.info);
    // Gone from the server (restarted without resuming, or the link does not come back): counts as ended.
    const ended = pty.info.exitedAt !== undefined || this.isGone(pty.fresh);
    this.view.renderWho(this.liveWho(pty.info, agent, ended));
    this.actions.withTakeover = false;
    this.actions.render(ended ? null : (agent ?? null));
    this.tabs.render(agent ? agent.id : null);
    this.view.setMode(false);
  }

  /** The snapshot list carries the newest state (ended, exit code); remembers that the pty showed up there. */
  private syncWithSnapshot(info: PtyInfo): { info: PtyInfo; fresh: PtyInfo | null } {
    const fresh = this.ctx.store.snapshot?.ptys?.find((pty) => pty.id === info.id) ?? null;
    if (fresh) {
      this.info = fresh;
      this.seen = true;
    }
    return { info: this.info ?? info, fresh };
  }

  private isGone(fresh: PtyInfo | null): boolean {
    return (this.seen && !!this.ctx.store.snapshot && fresh === null) || this.link === 'lost';
  }

  /** Who the bar shows for a pty running here. With no conversation title, the room name (the whole path squeezed the agent name). */
  private liveWho(info: PtyInfo, agent: AgentInfo | undefined, ended: boolean): WhoView {
    const room = agent ? this.ctx.store.room(agent.roomId) : undefined;
    return {
      name: agent?.name ?? 'Claude Code',
      account: { info: this.ctx.account(info.account), id: info.account },
      roomText: agent?.title ?? room?.name ?? folderName(info.cwd),
      stateText: this.stateText(info, agent, ended),
    };
  }

  private selectPendingAgent(agent: AgentInfo | undefined, info: PtyInfo): void {
    if (!agent || this.pendingSelect !== info.agentId) return;
    this.pendingSelect = null;
    this.ctx.select({ type: 'agent', id: agent.id });
  }

  private stateText(info: PtyInfo, agent: AgentInfo | undefined, ended: boolean): string {
    if (ended) return tr('encerrado');
    if (this.link === 'reconnecting') return tr('reconectando…');
    if (agent) return '';
    return info.resumed ? tr('retomando…') : tr('iniciando…');
  }

  /** Session open in another terminal: who it is, what it is about and the "Assumir daqui". */
  private renderExternal(id: string): void {
    // Taken over (from here or from another browser tab): it becomes the real terminal.
    const own = this.ptyOf(id);
    if (own) return this.show(own);
    const agent = this.ctx.agent(id);
    const room = agent ? this.ctx.store.room(agent.roomId) : undefined;
    this.view.renderWho(
      {
        name: agent?.name ?? tr('Agente'),
        account: agent ? { info: this.ctx.account(agent.account), id: agent.account } : null,
        roomText: room?.name ?? '',
        stateText: agent ? tr('em outro terminal') : tr('saiu do escritório'),
      },
      agent?.title ?? '',
    );
    this.actions.withTakeover = true;
    this.actions.render(agent ?? null);
    this.tabs.render(agent ? id : null);
    this.view.setMode(true);
  }

  private onKeydown(event: KeyboardEvent): void {
    event.stopPropagation();
    // Outside the terminal (on the bar, on the tabs): Esc closes the window; F6 goes back to the terminal.
    if (event.ctrlKey || event.metaKey || event.altKey || this.pane?.el.contains(event.target as Node)) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      this.close();
    } else if (event.key === 'F6' && this.info && !this.view.screen.hidden) {
      event.preventDefault();
      this.pane?.focus();
    }
  }

  private reveal(): void {
    if (this.el.hidden) {
      this.movable.restore();
      const active = document.activeElement;
      this.opener = active instanceof HTMLElement && active !== document.body && !this.el.contains(active) ? active : null;
    }
    this.el.hidden = false;
    this.onShow?.();
  }

  private show(pty: PtyInfo, fresh = false): void {
    if (this.info?.id !== pty.id) {
      this.seen = false;
      this.link = 'live';
    }
    this.info = pty;
    this.external = null;
    if (fresh) this.pendingSelect = pty.agentId;
    this.reveal();
    this.render();
    void this.ensurePane().then((pane) => {
      if (this.info?.id !== pty.id) return;
      pane.attach(pty.id);
      requestAnimationFrame(() => {
        pane.refit(true);
        pane.focus();
      });
    });
    this.ctx.invalidate();
  }

  private ensurePane(): Promise<PtyPane> {
    if (this.pane) return Promise.resolve(this.pane);
    this.loading ??= import('./ptypane.component').then(({ PtyPane: Pane }) => {
      this.pane = new Pane(
        () => this.ctx.invalidate(),
        (link) => {
          this.link = link;
          this.render();
        },
        () => this.view.closeButton.focus(),
      );
      this.view.screen.append(this.pane.el);
      return this.pane;
    });
    return this.loading;
  }
}
