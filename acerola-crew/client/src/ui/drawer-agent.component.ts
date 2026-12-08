// Agent view of the details drawer: assembles the hero, status, terminal button, alerts, permission card, shells, current
// activity, message box, tasks, team, timeline and statistics, and redraws them for the selected agent.
import type { AgentInfo } from '../../../shared/types.type';
import type { CharacterEditor } from './character-editor.component';
import type { UiContext } from './context.type';
import { AgentAlert } from './drawer-alert.component';
import { MessageSection, NowSection } from './drawer-activity.component';
import { AgentHero } from './drawer-hero.component';
import { ShellWaitArea } from './drawer-shell-wait.component';
import { AgentStatusRow } from './drawer-status.component';
import { StatsSection } from './drawer-stats.component';
import { TasksSection, TeamSection } from './drawer-team.component';
import { TerminalButton } from './drawer-terminal.component';
import { AgentTimeline } from './drawer-timeline.component';
import type { AgentRef, AgentViewData } from './drawer.type';
import { h, setHidden } from './dom.component';
import { favorites } from './favorites.component';
import { shellWaitIn, visibleShells } from './model.module';
import { PermissionCard } from './permission.component';
import { CODEX_LIVE_HINT, providerOf } from './provider.module';
import type { PtyControl } from './pty.component';
import { SocialSection } from './social.component';
import type { TerminalControl } from './terminal.component';
import { richText } from './usage.component';

/** The details of the selected agent. */
export class AgentView {
  /** The view element. */
  readonly el: HTMLElement;
  private id = '';
  private last: AgentInfo | null = null;
  private readonly hero: AgentHero;
  private readonly status: AgentStatusRow;
  private readonly terminalButton: TerminalButton;
  private readonly alert: AgentAlert;
  /** Permission request (or question) to answer from here (replaces the generic alert while it exists). */
  private readonly permission: PermissionCard;
  private readonly shells: ShellWaitArea;
  private readonly now: NowSection;
  private readonly messages: MessageSection;
  private readonly social: SocialSection;
  private readonly tasks: TasksSection;
  private readonly team: TeamSection;
  private readonly timeline: AgentTimeline;
  private readonly stats: StatsSection;
  /** The Codex hint on how to get live updates and approvals here. */
  private readonly codexHint: HTMLElement;

  constructor(
    private readonly ctx: UiContext,
    terminal: TerminalControl,
    pty: PtyControl,
  ) {
    // A star ticked in the History or in another tab: update this one.
    favorites.subscribe(() => this.render());
    const selected: AgentRef = { id: () => this.id, agent: () => this.last };
    this.hero = new AgentHero(ctx, selected);
    this.status = new AgentStatusRow(ctx, { follow: () => this.toggleFollow(), dismiss: () => this.id && ctx.dismissAgent(this.id) });
    this.terminalButton = new TerminalButton(ctx, terminal, pty, selected);
    this.alert = new AgentAlert(ctx);
    this.permission = new PermissionCard(ctx);
    this.shells = new ShellWaitArea(ctx);
    this.now = new NowSection();
    this.messages = new MessageSection(ctx);
    this.social = new SocialSection(ctx);
    this.tasks = new TasksSection();
    this.team = new TeamSection(ctx);
    this.timeline = new AgentTimeline(ctx);
    this.stats = new StatsSection(ctx, () => this.last?.sessionId ?? '');
    this.codexHint = h('p', { class: 'ui-codex-hint', hidden: true }, ...richText(CODEX_LIVE_HINT));
    this.el = this.assemble();
  }

  /** Puts the parts in the order they show. */
  private assemble(): HTMLElement {
    return h(
      'div',
      { class: 'ui-drawer__view ui-agent-view' },
      ...this.hero.nodes,
      this.status.el,
      ...this.terminalButton.nodes,
      this.alert.el,
      this.permission.el,
      ...this.shells.nodes,
      this.now.el,
      this.messages.el,
      this.social.el,
      this.tasks.el,
      ...this.team.nodes,
      this.timeline.el,
      this.stats.el,
      this.codexHint,
    );
  }

  /** The editor of the selected agent's character. */
  get character(): CharacterEditor {
    return this.hero.character;
  }

  /** Id of the selected agent. */
  get agentId(): string {
    return this.id;
  }

  /** Selects the agent to show (no-op when it is already shown). */
  open(id: string): void {
    if (this.id === id) return;
    this.hero.character.open(id);
    this.id = id;
    this.last = null;
    this.timeline.open(id);
    this.tasks.clear();
    this.team.clear();
    this.shells.clear();
    this.now.collapse();
  }

  /** Opens (or closes) this agent's terminal. */
  toggleTerminal(): void {
    this.terminalButton.toggle();
  }

  /** Toggles the camera follow of the selected agent. */
  toggleFollow(): void {
    const follow = !this.ctx.world.getOptions().followSelected;
    this.ctx.world.setOptions({ followSelected: follow });
    // Focus again with the new option: turning it on starts following; turning it off keeps the agent centered, still.
    if (this.id) this.ctx.focusSelection();
    this.ctx.invalidate();
  }

  /** Redraws every part for the selected agent. */
  render(): void {
    const live = this.ctx.agent(this.id);
    if (live) this.last = live;
    const agent = this.last;
    if (!agent) return;
    const provider = providerOf(agent);
    const data: AgentViewData = {
      agent,
      live,
      now: this.ctx.now(),
      account: this.ctx.account(agent.account),
      room: this.ctx.store.room(agent.roomId),
      provider,
      codex: provider === 'codex',
    };
    this.el.classList.toggle('is-gone', !live);
    this.hero.render(data);
    this.renderStatusAndAlerts(data);
    this.renderBody(data);
  }

  /** Status, terminal button, alert, permission card and shells. */
  private renderStatusAndAlerts(data: AgentViewData): void {
    const { agent, live, now } = data;
    // Stopped on a long command shows as "Waiting for the shell", as in the office.
    const wait = live ? shellWaitIn(agent, this.ctx.store.snapshot?.agents ?? [], now) : null;
    this.status.render(data, wait);
    this.terminalButton.render(!!live);
    this.permission.render(live);
    this.alert.render(data, this.permission.visible);
    // Without shells of its own, show the ones it waits for from a subagent.
    const own = live ? visibleShells(agent, now) : [];
    this.shells.render({ wait, jobs: own.length || !wait ? own : wait.jobs, now });
  }

  /** Activity, messages, social life, tasks, team, timeline and statistics. */
  private renderBody(data: AgentViewData): void {
    const { agent, live, now } = data;
    this.now.render(agent, now);
    this.messages.render(agent, live, this.id);
    // Social life (personality, wallet, wheels): only for who is in the office.
    if (live) this.social.render(agent.id, now);
    else setHidden(this.social.el, true);
    this.tasks.render(agent);
    this.team.render(agent);
    this.timeline.render(agent);
    this.stats.render(agent, now);
    // Codex: how to get live updates and approvals here (the server does not say yet whether its hooks are on).
    setHidden(this.codexHint, !data.codex || agent.kind !== 'main' || !live || this.ctx.store.replaying);
  }
}
