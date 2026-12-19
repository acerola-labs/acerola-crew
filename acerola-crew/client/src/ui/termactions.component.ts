// Buttons at the top of the terminal window: "Assumir daqui" (a session open in another terminal: ends it there and
// continues the same conversation here, interactive) and "Encerrar". Both ask for a second click.
// Only for real main agents (the demo ones have no process) and with the interactive terminal on.
import type { AgentInfo } from '../../../shared/types.type';
import { ConfirmTimer } from './confirm-timer.module';
import type { UiContext } from './context.type';
import { h, setHidden, setText, setTitle } from './dom.component';
import type { PtyControl } from './pty.component';
import { ptyControllable } from './ptyapi.module';
import { tr } from '../../../shared/i18n.module';

/** How long a button keeps asking for the second click. */
const CONFIRM_MS = 4000;

type ActionKind = 'stop' | 'takeover';

/** What the button shows while its action runs. */
const PROGRESS_TEXT: Record<ActionKind, string> = { stop: tr('Encerrando…'), takeover: tr('Assumindo…') };

/** The "Assumir daqui" and "Encerrar" buttons of the window bar. */
export class TermActions {
  readonly el: HTMLElement;
  private agent: AgentInfo | null = null;
  private takeButton: HTMLButtonElement;
  private stopButton: HTMLButtonElement;
  private message: HTMLElement;
  private confirm = new ConfirmTimer<ActionKind>();
  private busy = false;
  private jobs: Record<ActionKind, (agent: AgentInfo) => Promise<void>> = {
    stop: (agent) => (this.onStop ? this.onStop(agent) : this.pty.stop(agent.id)),
    takeover: (agent) => this.pty.takeover(agent.id),
  };

  constructor(
    private ctx: UiContext,
    private pty: PtyControl,
    /** Show "Assumir daqui" (a session open in another terminal). */
    public withTakeover: boolean,
    /** Ends this agent (default: through the API; in the interactive window, closes the pty). */
    private onStop?: (agent: AgentInfo) => Promise<void>,
  ) {
    this.takeButton = h('button', { class: 'ui-btn ui-btn--sm ui-btn--accent', type: 'button', on: { click: () => this.run('takeover') } });
    setTitle(this.takeButton, tr('Encerra a sessão no terminal onde ela está e continua a mesma conversa aqui, podendo digitar'));
    this.stopButton = h('button', { class: 'ui-btn ui-btn--sm ui-btn--danger', type: 'button', on: { click: () => this.run('stop') } });
    setTitle(this.stopButton, tr('Encerra esta sessão do Claude Code (a conversa fica salva)'));
    this.message = h('span', { class: 'ui-termact__msg', role: 'status', hidden: true });
    this.el = h('span', { class: 'ui-termact', hidden: true }, this.message, this.takeButton, this.stopButton);
  }

  /** `agent` = agent present in the window (null = history session, left, or none). */
  render(agent: AgentInfo | null): void {
    if (agent?.id !== this.agent?.id) {
      this.confirm.reset();
      this.showMessage('');
    }
    this.agent = agent;
    const usable = ptyControllable(agent) && this.pty.enabled;
    setHidden(this.el, !usable);
    if (!usable) return;
    setHidden(this.takeButton, !this.withTakeover);
    this.renderButton(this.takeButton, 'takeover', tr('Assumir daqui'));
    this.renderButton(this.stopButton, 'stop', tr('Encerrar'));
  }

  private renderButton(button: HTMLButtonElement, kind: ActionKind, label: string): void {
    const asking = this.confirm.value === kind;
    setText(button, asking ? tr('Confirmar?') : label);
    button.classList.toggle('is-confirm', asking);
    button.disabled = this.busy;
  }

  private run(kind: ActionKind): void {
    const agent = this.agent;
    if (!agent || this.busy) return;
    if (this.confirm.value !== kind) {
      this.confirm.arm(kind, CONFIRM_MS, () => this.ctx.invalidate());
      this.ctx.invalidate();
      return;
    }
    this.confirm.reset();
    this.busy = true;
    this.showMessage(PROGRESS_TEXT[kind]);
    this.ctx.invalidate();
    this.jobs[kind](agent)
      .then(() => this.showMessage(''))
      .catch((err: Error) => this.showMessage(tr('Não deu: {0}', [err.message]), true))
      .finally(() => {
        this.busy = false;
        this.ctx.invalidate();
      });
  }

  private showMessage(text: string, error = false): void {
    setText(this.message, text);
    setHidden(this.message, !text);
    setTitle(this.message, text);
    this.message.classList.toggle('is-error', error);
  }
}
