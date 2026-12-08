// Message box: sends a text to the main agent through the Crew (POST /api/messages) and the crew-messages plugin delivers
// it to the session as if you had typed it (on Codex, `codex queue` puts it in the session queue, which uses it when it
// goes idle). It lives in the agent drawer and in the terminal footer (live session only). Enter sends, Shift+Enter
// breaks the line; the status line follows the delivery (GET /api/messages/:id) until it is resolved. Keys typed here do
// not trigger the global shortcuts. The draft of each agent is kept (in memory only) when switching agent. The microphone
// (ui/dictation.component.ts, local Whisper on the Mac) puts the dictated text at the caret; it shows when dictation works
// from here. The `/` and `@` menu lives in ui/composer-menu.component.ts, the attachments (pasted or dropped images and
// files, one list per agent like the draft) in ui/composer-attachments.component.ts, and the delivery and its polling in
// ui/composer-delivery.module.ts. The pure logic is in ui/composer-model.module.ts.
import { MESSAGE_MAX } from '../../../shared/messages.module';
import type { AgentInfo, Provider } from '../../../shared/types.type';
import { ComposerAttachments } from './composer-attachments.component';
import { postMessage, SendTracker } from './composer-delivery.module';
import { ComposerDictation } from './composer-dictation.component';
import { ComposerMenu, type MenuHost } from './composer-menu.component';
import { ComposerView } from './composer-view.component';
import { canSend, composerMode, enterSends, isSettled, messageText, sendStatusText, type ComposerMode } from './composer-model.module';
import type { UiContext } from './context.type';
import { h } from './dom.component';
import { access } from '../net/access.module';
import { tr } from '../../../shared/i18n.module';

/** Where the box lives: in the agent drawer or in the terminal footer. */
export type ComposerVariant = 'drawer' | 'terminal';

/** Options of the message box. */
export interface ComposerOptions {
  /** Esc inside the box: where the focus goes (default: it just leaves the box). */
  onEscape?: () => void;
}

/** The message box of an agent. */
export class MessageComposer {
  readonly el: HTMLElement;
  /** Agent of the box (or the conversation key, in the history terminal). */
  private agentId = '';
  private mode: ComposerMode = { kind: 'off', text: '' };
  /** Draft per agent: it rules the content of the box. */
  private readonly drafts = new Map<string, string>();
  /** The tool of the agent in the box. */
  private provider: Provider = 'claude';
  /** What the box shows now ("<agent>|<ready>"): when it changes, the content comes from the draft. */
  private shown = '';
  private readonly box: HTMLTextAreaElement;
  private readonly view: ComposerView;
  private readonly dictation: ComposerDictation;
  private readonly menu: ComposerMenu;
  private readonly attachments: ComposerAttachments;
  private readonly tracker: SendTracker;

  constructor(
    private readonly ctx: UiContext,
    private readonly variant: ComposerVariant,
    private readonly opts: ComposerOptions = {},
  ) {
    const terminal = variant === 'terminal';
    this.box = this.buildBox(terminal);
    this.attachments = new ComposerAttachments({
      currentKey: () => this.agentId,
      changed: () => this.syncButton(),
      problem: (text) => this.dictation.say(text, true),
    });
    this.menu = this.buildMenu();
    this.tracker = new SendTracker(ctx.store, (agentId) => {
      if (agentId === this.agentId) this.syncButton();
      ctx.invalidate();
    });
    this.dictation = this.buildDictation();
    this.view = new ComposerView({
      variant,
      box: this.box,
      menuEl: this.menu.el,
      attachmentsEl: this.attachments.el,
      dictationLine: this.dictation.statusEl,
      micButton: this.dictation.button.el,
      onSend: () => void this.send(),
    });
    this.el = this.view.el;
    this.attachments.watchDrops(
      this.el,
      () => this.mode.kind === 'ready',
      () => this.box.focus({ preventScroll: true }),
    );
  }

  private buildMenu(): ComposerMenu {
    const host: MenuHost = {
      box: this.box,
      store: this.ctx.store,
      agentId: () => this.agentId,
      ready: () => this.mode.kind === 'ready',
      provider: () => this.provider,
      saveDraft: () => this.drafts.set(this.agentId, this.box.value),
      refreshBox: () => this.refreshBox(),
    };
    return new ComposerMenu(host, this.variant);
  }

  private buildDictation(): ComposerDictation {
    return new ComposerDictation({
      box: this.box,
      drafts: this.drafts,
      currentKey: () => this.agentId,
      textChanged: () => this.refreshBox(),
      invalidate: () => this.ctx.invalidate(),
    });
  }

  /** The text of the box changed from outside the keyboard: resizes it and refreshes the send button. */
  private refreshBox(): void {
    this.resize();
    this.syncButton();
  }

  private buildBox(terminal: boolean): HTMLTextAreaElement {
    const box = h('textarea', {
      class: `ui-msg__input${terminal ? ' ui-term__input' : ''}`,
      attrs: { rows: 1, maxlength: MESSAGE_MAX, autocomplete: 'off', enterkeyhint: 'send' },
    });
    box.addEventListener('input', () => {
      this.drafts.set(this.agentId, box.value);
      this.resize();
      this.syncButton();
      this.menu.reopen();
      this.menu.sync();
    });
    box.addEventListener('focus', () => {
      this.resize();
      this.menu.sync();
    });
    box.addEventListener('blur', () => this.menu.sync());
    // The caret left the command name (arrows, click): the menu closes; back, it opens.
    box.addEventListener('keyup', () => this.menu.sync());
    box.addEventListener('click', () => this.menu.sync());
    box.addEventListener('keydown', (event) => this.onKey(event));
    // Paste: an image or file on the clipboard becomes an attachment (pasted text follows the normal path).
    box.addEventListener('paste', (event) => {
      const files = [...(event.clipboardData?.files ?? [])];
      if (!files.length || this.mode.kind !== 'ready') return;
      event.preventDefault();
      this.attachments.add(files);
    });
    return box;
  }

  /**
   * Updates the box for `agent` (undefined = none: a history session or an agent that left); `key` identifies the
   * draft. Returns the mode: the drawer hides the section when it is 'off'.
   */
  render(agent: AgentInfo | undefined, key = agent?.id ?? ''): ComposerMode['kind'] {
    const store = this.ctx.store;
    const mode = composerMode(agent, {
      enabled: store.mock || !!store.snapshot?.meta.messages,
      local: store.mock || access().messages,
      replaying: store.replaying,
    });
    this.mode = mode;
    const ready = mode.kind === 'ready';
    this.provider = agent?.provider === 'codex' ? 'codex' : 'claude';
    this.swapConversation(key, ready);
    this.view.renderBox(agent, mode);
    this.dictation.refresh(ready);
    this.view.renderHints(mode, this.provider);
    this.syncButton();
    this.menu.sync();
    this.renderStatus(key);
    return mode.kind;
  }

  /** Agent switched (or the box became valid/invalid): the content comes from the saved draft. */
  private swapConversation(key: string, ready: boolean): void {
    const shown = `${key}|${ready}`;
    if (shown === this.shown) return;
    // Recording for another agent: stops without transcribing (the speech was for that one).
    this.dictation.button.cancel();
    this.shown = shown;
    this.agentId = key;
    this.box.value = ready ? (this.drafts.get(key) ?? '') : '';
    this.attachments.show(key, ready);
    this.box.style.height = '';
    if (ready) requestAnimationFrame(() => this.resize());
  }

  private renderStatus(key: string): void {
    const state = this.tracker.state(key);
    this.view.renderStatus(sendStatusText(state, Date.now(), this.tracker.providerOf(key) ?? this.provider), state);
  }

  /**
   * Sends a ready-made text through the agent of the box (reply button of an end-of-turn question, ui/reply.component.ts):
   * the text enters the box and takes the same path as Enter, so the status line follows the delivery and, if refused,
   * the text stays there to try again. `false` = the box is not ready to send.
   */
  sendText(text: string): boolean {
    if (this.mode.kind !== 'ready' || !canSend(text)) return false;
    this.drafts.set(this.agentId, text);
    this.box.value = text;
    this.resize();
    void this.send();
    return true;
  }

  /** The box can send now (main agent present, feature on, local page, plugin connected). */
  get ready(): boolean {
    return this.mode.kind === 'ready';
  }

  // ---------------------------------------------------------------- internals

  private onKey(event: KeyboardEvent): void {
    // The global shortcuts (F, T, P, /, arrows...) do not apply inside the box. With Ctrl/⌘ the key goes on
    // (Ctrl/⌘+F searches the terminal conversation; the global shortcuts ignore those combinations).
    if (!event.ctrlKey && !event.metaKey) event.stopPropagation();
    if (this.menu.handleKey(event)) return;
    if (event.key === 'Escape') {
      // Esc only leaves the box (the next one closes the terminal or the drawer).
      event.preventDefault();
      event.stopPropagation();
      if (this.opts.onEscape) this.opts.onEscape();
      else this.box.blur();
      return;
    }
    if (enterSends(event)) {
      event.preventDefault();
      void this.send();
    }
  }

  private syncButton(): void {
    const files = this.attachments.count(this.agentId);
    this.view.setSendDisabled(
      this.mode.kind !== 'ready' || !canSend(this.box.value, files) || this.tracker.state(this.agentId)?.phase === 'sending',
    );
  }

  /** Grows with the text up to the CSS limit (~6 lines; then it scrolls). Hidden, it measures when it shows up. */
  private resize(): void {
    const box = this.box;
    if (!box.isConnected || box.offsetParent === null) return;
    box.style.height = 'auto';
    box.style.height = `${box.scrollHeight + box.offsetHeight - box.clientHeight}px`;
  }

  private async send(): Promise<void> {
    const agentId = this.agentId;
    const raw = this.box.value;
    const files = this.attachments.pending(agentId);
    if (this.mode.kind !== 'ready' || !canSend(raw, files.length) || this.tracker.state(agentId)?.phase === 'sending') return;
    this.tracker.rememberProvider(agentId, this.provider);
    this.tracker.set(agentId, { phase: 'sending', at: Date.now() });
    const result = await postMessage(
      this.ctx.store,
      agentId,
      messageText(raw),
      files.map((pending) => pending.file),
    );
    if ('error' in result) {
      // Refused: the text stays in the box to try again.
      this.tracker.set(agentId, { phase: 'rejected', error: result.error, at: Date.now() });
      return;
    }
    // Queued: the sent attachments leave the box (the ones pasted while sending stay for the next one).
    for (const pending of files) this.attachments.remove(agentId, pending);
    this.clearSentDraft(agentId, raw);
    const sent = result.message;
    this.tracker.set(agentId, { phase: sent.status, id: sent.id, error: sent.error, at: Date.now() });
    if (!isSettled(sent.status)) this.tracker.poll(agentId, sent.id, Date.now());
  }

  /** The box empties after a send (unless you kept writing while it went out). */
  private clearSentDraft(agentId: string, sentText: string): void {
    if ((this.drafts.get(agentId) ?? '') !== sentText) return;
    this.drafts.delete(agentId);
    if (this.agentId === agentId && this.box.value === sentText) {
      this.box.value = '';
      this.resize();
    }
  }
}
