// "Open terminal" button of the agent view and the line that explains why it is disabled.
import { access } from '../../net/access.module';
import { engineName } from '../../../../shared/engines.module';
import type { AgentInfo } from '../../../../shared/types.type';
import type { UiContext } from '../context.type';
import type { AgentRef } from './drawer.type';
import { h, setAttr, setHidden, setText, setTitle } from '../dom.component';
import { ICONS } from '../icons/icons.module';
import { providerOf } from '../provider.module';
import type { PtyControl } from '../pty.component';
import { ptyControllable } from '../ptyapi.module';
import { TERMINAL_UNAVAILABLE_HINT, type TerminalControl } from '../terminal/terminal.component';
import { tr } from '../../../../shared/i18n.module';

const WHY_VISIBLE_MS = 8_000;

/** How the session can be reached from the terminal button. */
type TerminalKind = 'interactive' | 'other' | 'live' | 'none';

/** What the title of the button depends on. */
interface TitleState {
  agent: AgentInfo | null;
  /** The pty controls can take the session over from here. */
  controllable: boolean;
}

/** The short badge on the button for each kind. */
const KIND_BADGE: Record<TerminalKind, () => string> = {
  interactive: () => tr('interativo'),
  live: () => tr('ao vivo'),
  other: () => tr('em outro terminal'),
  none: () => '',
};

/** The tooltip of an available terminal for each kind. */
const KIND_TITLE: Record<TerminalKind, (state: TitleState) => string> = {
  live: (state) =>
    tr('Ver a conversa desta sessão como no {0}, ao vivo{1} (T)', [
      providerOf(state.agent) === 'codex' ? engineName('codex') : tr('terminal do Claude Code'),
      state.controllable ? tr('; "Assumir daqui" continua nela aqui') : '',
    ]),
  interactive: () => tr('Abrir o terminal desta sessão, que roda aqui no Crew (T)'),
  other: () => tr('Abrir o terminal: a sessão roda em outro terminal; dá para assumir daqui (T)'),
  none: () => tr('Abrir o terminal: a sessão roda em outro terminal; dá para assumir daqui (T)'),
};

/** The terminal call-to-action. */
export class TerminalButton {
  /** The nodes the view places: the button and the "why" line. */
  readonly nodes: HTMLElement[];
  private readonly button: HTMLButtonElement;
  private readonly label = h('span', { class: 'ui-term-cta__label', text: tr('Abrir terminal') });
  private readonly badge = h('span', { class: 'ui-term-cta__ro', text: tr('ao vivo') });
  /** Why the terminal does not open: a phone has no hover to read the title, so a tap shows the reason here. */
  private readonly why = h('p', { class: 'ui-term-cta__why', hidden: true, attrs: { role: 'status' } });
  private whyTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly ctx: UiContext,
    private readonly terminal: TerminalControl,
    private readonly pty: PtyControl,
    private readonly selected: AgentRef,
  ) {
    const icon = h('span', { class: 'ui-term-cta__icon', attrs: { 'aria-hidden': 'true' } });
    icon.innerHTML = ICONS.terminal;
    this.button = h(
      'button',
      { class: 'ui-btn ui-term-cta', type: 'button', attrs: { 'aria-pressed': 'false' }, on: { click: () => this.toggle() } },
      icon,
      this.label,
      this.badge,
      h('kbd', { class: 'ui-kbd', text: 'T', attrs: { 'aria-hidden': 'true' } }),
    );
    this.nodes = [this.button, this.why];
  }

  /** Opens (or closes) this agent's terminal; off without local access or after it left. */
  toggle(): void {
    const id = this.selected.id();
    if (!id) return;
    if (this.button.getAttribute('aria-disabled') === 'true') {
      this.explainDisabled();
      return;
    }
    setHidden(this.why, true);
    if (this.ctx.terminals) this.ctx.terminals.toggle(id, this.button);
    else this.terminal.toggle(id, this.button);
  }

  /** Redraws the button for the current state of the terminal and the agent. */
  render(live: boolean): void {
    const id = this.selected.id();
    const agent = this.selected.agent();
    const router = this.ctx.terminals;
    const available = (router ? router.available : !!this.ctx.store.snapshot?.meta.terminal) && access().terminal;
    const open = (router ? router.openAgentId : this.terminal.agentId) === id;
    const kind = this.kindFor(id, agent);
    setText(this.badge, KIND_BADGE[kind]());
    // aria-disabled (not disabled): the button stays focusable and the hint explaining why shows on hover.
    const enabled = open || (available && live);
    if (enabled) setHidden(this.why, true);
    setAttr(this.button, 'aria-disabled', enabled ? null : 'true');
    this.button.classList.toggle('is-disabled', !enabled);
    setAttr(this.button, 'aria-pressed', String(open));
    this.button.classList.toggle('is-on', open);
    setText(this.label, open ? tr('Fechar terminal') : tr('Abrir terminal'));
    setTitle(this.button, this.titleFor({ open, available, live, kind, agent }));
  }

  /** On a phone there is no hover to read the hint: a tap shows the reason under the button. */
  private explainDisabled(): void {
    const reason = this.button.title;
    setText(this.why, reason);
    setHidden(this.why, false);
    this.ctx.announce(reason);
    if (this.whyTimer) clearTimeout(this.whyTimer);
    this.whyTimer = setTimeout(() => setHidden(this.why, true), WHY_VISIBLE_MS);
  }

  /** Interactive: Claude Code runs here (pty), or runs in another terminal and can be taken over from the window. */
  private kindFor(id: string, agent: AgentInfo | null): TerminalKind {
    if (!id) return 'none';
    if (this.ctx.terminals?.interactive(id)) return 'interactive';
    const readOnly = !!this.ctx.store.snapshot?.meta.terminal;
    return !readOnly && this.pty.enabled && ptyControllable(agent) ? 'other' : 'live';
  }

  private titleFor(state: { open: boolean; available: boolean; live: boolean; kind: TerminalKind; agent: AgentInfo | null }): string {
    if (state.open) return tr('Fechar o terminal (T)');
    if (!state.available)
      return this.ctx.store.replaying
        ? tr('Sem terminal no timelapse: a conversa é a de agora, não a do momento reproduzido.')
        : TERMINAL_UNAVAILABLE_HINT;
    if (!state.live) return tr('O agente já saiu do escritório.');
    return KIND_TITLE[state.kind]({ agent: state.agent, controllable: this.pty.enabled && ptyControllable(state.agent) });
  }
}
