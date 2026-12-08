// The foot of the terminal window: the status line, the task list, the end-of-turn question and the message box.
import type { UiContext } from './context.type';
import { h } from './dom.component';
import { MessageComposer } from './composer.component';
import { ReplyCard } from './reply.component';
import { TerminalStatus } from './terminal-status.component';
import { TerminalTasks } from './terminal-tasks.component';

/** What the foot needs from the window that hosts it. */
export interface FootActions {
  /** Esc in the message box: the focus returns to the conversation (the next Esc closes the terminal). */
  onEscape(): void;
  /** Redraws the status line (the time beside the text moves on even without a new snapshot). */
  refreshStatus(): void;
}

/** The pieces at the bottom of the window, stacked in this order. */
export class TerminalFoot {
  /** The foot element. */
  readonly el: HTMLElement;
  readonly status: TerminalStatus;
  readonly tasks: TerminalTasks;
  /** Message box (only the live session of a main agent). */
  readonly composer: MessageComposer;
  /** End-of-turn question with the reply buttons, right above the box. */
  readonly reply: ReplyCard;

  constructor(ctx: UiContext, actions: FootActions) {
    this.status = new TerminalStatus(() => actions.refreshStatus());
    this.tasks = new TerminalTasks(ctx);
    this.composer = new MessageComposer(ctx, 'terminal', { onEscape: () => actions.onEscape() });
    this.reply = new ReplyCard(() => ctx.invalidate(), this.composer, 'terminal');
    this.el = h('div', { class: 'ui-term__foot' }, this.status.el, this.tasks.el, this.reply.el, this.composer.el);
  }
}
