// Floating tip of the character under the cursor: follows the character frame by frame.
import type { AgentInfo } from '../../../shared/types.type';
import type { UiComponent, UiContext } from './context.type';
import { h, setHidden, setText, setVariant } from './dom.component';
import { formatDuration } from './format.module';
import { shellStage, shellWaitIn, statusLabel, type ShellWait } from './model.module';
import { providerOf } from './provider.module';
import {
  createAccountChip,
  createActivityLine,
  createProviderTag,
  createStatusDot,
  updateAccountChip,
  updateActivityLine,
  updateProviderTag,
  updateShellActivityLine,
  updateStatusDot,
} from './widgets.component';
import { tr } from '../../../shared/i18n.module';

/** Distance kept from the window edges. */
const EDGE_MARGIN_PX = 8;
/** Space the top bar takes: a tip that would go under it opens below the character instead. */
const TOPBAR_CLEARANCE_PX = 72;
/** Gap between the tip and the character it describes. */
const TIP_GAP_PX = 10;
/** How far below the anchor point the tip sits when it opens downwards. */
const BELOW_OFFSET_PX = 46;
/** The "for how long" line only shows from this time in the same status. */
const SINCE_MIN_MS = 60_000;

/** Status line: what the agent waits for, or its status (plus the sub-agent role). */
function statusText(agent: AgentInfo, status: string): string {
  if (agent.status === 'waiting' && agent.waitingFor) return `${statusLabel(agent.status)}: ${agent.waitingFor}`;
  return `${statusLabel(status as AgentInfo['status'])}${agent.kind === 'sub' ? ` · ${agent.role}` : ''}`;
}

/** How long the agent has been in the same status (once it is long enough to matter), empty before that. */
function sinceText(agent: AgentInfo, now: number): string {
  const inStatus = now - agent.statusSince;
  return agent.statusSince && inStatus >= SINCE_MIN_MS ? tr('há {0}', [formatDuration(inStatus)]) : '';
}

/** Top-left corner of the tip for a character at `anchor`, kept inside the window. */
function tipPosition(anchor: { x: number; y: number }, size: { width: number; height: number }): { x: number; y: number } {
  const x = Math.round(Math.min(innerWidth - size.width - EDGE_MARGIN_PX, Math.max(EDGE_MARGIN_PX, anchor.x - size.width / 2)));
  const below = anchor.y - size.height - TIP_GAP_PX < TOPBAR_CLEARANCE_PX;
  const y = Math.round(below ? anchor.y + BELOW_OFFSET_PX : anchor.y - size.height - TIP_GAP_PX);
  return { x, y };
}

/** The tip shown while the cursor is over a character. */
export class HoverTip implements UiComponent {
  readonly el: HTMLElement;
  private agentId: string | null = null;
  private frame = 0;
  private name: HTMLElement;
  private chip: HTMLElement;
  private providerTag: HTMLElement;
  private dot: HTMLElement;
  private status: HTMLElement;
  private activity: HTMLElement;
  private mood: HTMLElement;
  private task: HTMLElement;
  private since: HTMLElement;

  constructor(private ctx: UiContext) {
    this.name = h('strong', { class: 'ui-tip__name' });
    this.chip = createAccountChip('sm');
    this.providerTag = createProviderTag('ui-prov--xs');
    this.dot = createStatusDot();
    this.status = h('span', { class: 'ui-tip__status' });
    this.activity = createActivityLine();
    this.mood = h('div', { class: 'ui-tip__mood', hidden: true });
    this.task = h('div', { class: 'ui-tip__task', hidden: true });
    this.since = h('span', { class: 'ui-tip__since' });
    this.el = h(
      'div',
      { class: 'ui-tip', attrs: { 'aria-hidden': 'true' } },
      h('div', { class: 'ui-tip__top' }, this.name, this.chip, this.providerTag),
      this.task,
      h('div', { class: 'ui-tip__line' }, this.dot, this.status, this.since),
      this.activity,
      this.mood,
    );
    ctx.world.onHover((id) => this.setTarget(id));
  }

  private setTarget(id: string | null): void {
    if (id === this.agentId) return;
    this.agentId = id;
    this.el.classList.toggle('is-visible', !!id);
    cancelAnimationFrame(this.frame);
    if (id) {
      this.render();
      this.follow();
    }
  }

  /** Repositions every frame while someone is under the cursor. */
  private follow = (): void => {
    if (!this.agentId) return;
    const anchor = this.ctx.world.screenPositionOf(this.agentId);
    if (!anchor) {
      this.el.classList.remove('is-visible');
    } else {
      this.el.classList.add('is-visible');
      const { x, y } = tipPosition(anchor, { width: this.el.offsetWidth, height: this.el.offsetHeight });
      this.el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    }
    this.frame = requestAnimationFrame(this.follow);
  };

  render(): void {
    if (!this.agentId) return;
    const agent = this.ctx.agent(this.agentId);
    if (!agent) {
      this.setTarget(null);
      return;
    }
    const now = this.ctx.now();
    // Waiting for a shell: what it waits for (with the time running) and what it does meanwhile.
    const wait = shellWaitIn(agent, this.ctx.store.snapshot?.agents ?? [], now);
    this.renderIdentity(agent);
    this.renderStatus(agent, wait ? 'shell' : agent.status, now);
    this.renderActivity(agent, wait, now);
  }

  private renderIdentity(agent: AgentInfo): void {
    setText(this.name, agent.name);
    updateAccountChip(this.chip, this.ctx.account(agent.account), agent.account, agent.provider);
    updateProviderTag(this.providerTag, providerOf(agent));
  }

  private renderStatus(agent: AgentInfo, status: AgentInfo['status'] | 'shell', now: number): void {
    updateStatusDot(this.dot, status);
    setText(this.status, statusText(agent, status));
    setVariant(this.el, 'is-', status);
    // What the session is about (title) and for how long it has been in this state (e.g. idle for 12 min).
    const title = agent.title?.trim();
    setHidden(this.task, !title);
    if (title) setText(this.task, title);
    setText(this.since, sinceText(agent, now));
  }

  private renderActivity(agent: AgentInfo, wait: ShellWait | null | undefined, now: number): void {
    if (wait) updateShellActivityLine(this.activity, wait, now);
    else updateActivityLine(this.activity, agent.activity);
    setHidden(this.mood, !wait);
    if (!wait) return;
    const stage = shellStage(now - wait.since);
    setText(this.mood, `${stage.emoji} ${stage.text}`);
  }
}
