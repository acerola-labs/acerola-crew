// Dictation of the message composer (ui/composer.component.ts): the microphone button, the status line (recording,
// transcribing, language, error) and where the dictated text goes: at the caret of the box, or at the end of the draft
// of the agent that was dictated for (the agent may change while the Mac transcribes).
import { MESSAGE_MAX } from '../../../../shared/messages.module';
import { DictationButton, dictationAvailable, insertDictation } from '../dictation/dictation.component';
import { h, setHidden, setText } from '../dom.component';

/** How long a dictation notice that is not an error stays on screen. */
const NOTICE_MS = 6_000;

/** What the dictation needs from the composer. */
export interface DictationHost {
  readonly box: HTMLTextAreaElement;
  /** The drafts per conversation key. */
  readonly drafts: Map<string, string>;
  /** The key of the conversation shown in the box. */
  currentKey(): string;
  /** The text of the box changed: resize it and refresh the send button. */
  textChanged(): void;
  /** Availability of dictation changed: ask for a new render. */
  invalidate(): void;
}

/** The microphone button and the dictation line of the message box. */
export class ComposerDictation {
  readonly button: DictationButton;
  /** The dictation line. */
  readonly statusEl: HTMLElement;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** Draft that receives the dictation in progress. */
  private key = '';
  private available = false;

  constructor(private readonly host: DictationHost) {
    this.statusEl = h('p', { class: 'ui-msg__status ui-msg__dictation', role: 'status', hidden: true, attrs: { 'aria-live': 'polite' } });
    this.button = new DictationButton(
      (dictated) => this.insert(dictated.text),
      (text, error) => this.say(text, error),
      { compact: true, onStart: () => (this.key = host.currentKey()) },
    );
    this.button.el.classList.add('ui-msg__mic');
    setHidden(this.button.el, true);
  }

  /** Shows or hides the button: dictation must work from here, and the box be ready (or still transcribing). */
  refresh(ready: boolean): void {
    // Cached query (30 s): the Mac may install Whisper or stop the helper with the page open.
    void dictationAvailable().then((available) => {
      if (available === this.available) return;
      this.available = available;
      this.host.invalidate();
    });
    // Transcribing: the button stays until the text arrives (it goes to the draft of whoever dictated).
    setHidden(this.button.el, !this.available || (!ready && !this.button.busy));
  }

  /** Dictated text: at the caret, if the box is still the one that dictated; otherwise at the end of that agent's draft. */
  private insert(text: string): void {
    const { box, drafts } = this.host;
    const key = this.key;
    if (key !== this.host.currentKey() || box.disabled) {
      const current = drafts.get(key) ?? '';
      drafts.set(key, insertDictation(current, current.length, current.length, text).value.slice(0, MESSAGE_MAX));
      return;
    }
    const { value, caret } = insertDictation(box.value, box.selectionStart ?? box.value.length, box.selectionEnd ?? box.value.length, text);
    box.value = value.slice(0, MESSAGE_MAX);
    drafts.set(key, box.value);
    this.host.textChanged();
    box.focus({ preventScroll: true });
    box.setSelectionRange(caret, caret);
  }

  /** Shows a line in the dictation status; the ones that are not errors fade on their own. */
  say(text: string, error = false): void {
    if (this.timer) clearTimeout(this.timer);
    setText(this.statusEl, text);
    setHidden(this.statusEl, !text);
    this.statusEl.classList.toggle('is-error', error);
    // Success notices fade on their own; "Recording…" and "Transcribing…" stay until the next change.
    if (!error && !/…$/.test(text)) this.timer = setTimeout(() => setHidden(this.statusEl, true), NOTICE_MS);
  }
}
