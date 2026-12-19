// Details drawer (right): the selected agent or room. "Dismiss" removes the character from the office on this page until
// the session does something new (ui/dismiss.util.ts). Codex agent: "Codex" badge, its own texts (where to answer, the
// terminal, approval in place of the permission mode, no cost) and the Codex hooks hint.
import type { UiComponent, UiContext } from '../context.type';
import { AgentView } from './agent.component';
import { RoomView } from './room.component';
import { h, iconButton, setAttr, setText } from '../dom.component';
import { ICONS } from '../icons/icons.module';
import { Movable } from '../movable.component';
import type { PtyControl } from '../pty.component';
import type { TerminalControl } from '../terminal/terminal.component';
import { tr } from '../../../../shared/i18n.module';

/** What the drawer shows. */
type DrawerMode = 'agent' | 'room';

/** The details drawer. */
export class Drawer implements UiComponent {
  readonly el: HTMLElement;
  private readonly body: HTMLElement;
  private readonly agentView: AgentView;
  private readonly roomView: RoomView;
  private mode: DrawerMode | null = null;
  private readonly heading: HTMLElement;
  private readonly movable: Movable;
  /** Called when the drawer is released or goes back in place (the office's free area changes). */
  onLayoutChange: (() => void) | null = null;

  constructor(
    private readonly ctx: UiContext,
    terminal: TerminalControl,
    pty: PtyControl,
  ) {
    this.agentView = new AgentView(ctx, terminal, pty);
    this.roomView = new RoomView(ctx, pty);
    this.heading = h('span', { class: 'ui-drawer__kind' });
    const close = iconButton(ICONS.close, tr('Fechar detalhes (Esc)'), () => ctx.select(null));
    this.body = h('div', { class: 'ui-drawer__body' });
    const bar = h('div', { class: 'ui-drawer__bar' }, this.heading, close);
    this.el = h(
      'aside',
      { class: 'ui-panel ui-drawer', attrs: { 'aria-label': tr('Detalhes'), id: 'ui-drawer', 'aria-hidden': 'true' } },
      bar,
      this.body,
    );
    // Dragging by the bar releases the drawer: floating, it no longer covers the office's side.
    this.movable = new Movable(this.el, bar, {
      key: 'crew.move.drawer',
      enabled: () => !ctx.isNarrow(),
      onChange: () => this.onLayoutChange?.(),
    });
    this.el.inert = true;
  }

  /** Whether a view is showing. */
  get isOpen(): boolean {
    return this.mode !== null;
  }

  /** Released from its place (dragged by the bar). */
  get floating(): boolean {
    return this.movable.floating;
  }

  /** Toggles the camera follow when an agent is showing. */
  toggleFollow(): void {
    if (this.mode === 'agent') this.agentView.toggleFollow();
  }

  /** Redraws the drawer for the current selection. */
  render(): void {
    const selection = this.ctx.selection();
    const mode = selection?.type ?? null;
    if (mode !== this.mode) this.switchMode(mode);
    if (selection?.type === 'agent') {
      if (this.agentView.agentId !== selection.id) this.body.scrollTop = 0;
      this.agentView.open(selection.id);
      setText(this.heading, this.ctx.agent(selection.id)?.kind === 'sub' ? tr('Subagente') : tr('Agente'));
      this.agentView.render();
    } else if (selection?.type === 'room') {
      if (this.roomView.roomId !== selection.id) this.body.scrollTop = 0;
      this.roomView.open(selection.id);
      setText(this.heading, tr('Sala'));
      this.roomView.render();
    }
  }

  /** Swaps the view in the body, or closes the drawer when nothing is selected. */
  private switchMode(mode: DrawerMode | null): void {
    // Drawer closed or away from the agent: the editor closes, and on reopening it starts from the agent's current state.
    if (this.mode === 'agent') this.agentView.character.close();
    this.mode = mode;
    const views: Record<DrawerMode, HTMLElement> = { agent: this.agentView.el, room: this.roomView.el };
    this.body.replaceChildren(...(mode ? [views[mode]] : []));
    this.body.scrollTop = 0;
    this.el.classList.toggle('is-open', mode !== null);
    setAttr(this.el, 'aria-hidden', mode ? 'false' : 'true');
    this.el.inert = mode === null;
  }
}
