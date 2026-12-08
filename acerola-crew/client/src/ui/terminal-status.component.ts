// The status line at the bottom of the terminal ("✻ Trabalhando… (1 min)"), with the animated spinner while working.
import type { AgentInfo, RecentSession } from '../../../shared/types.type';
import { h, prefersReducedMotion, setHidden, setText, setTitle, setVariant } from './dom.component';
import { formatDateTime, formatDuration, formatElapsed, relativeTime } from './format.module';
import { providerOf } from './provider.module';
import { SPINNER, SPINNER_FRAMES_PER_TICK, SPINNER_MS } from './terminal.config';
import type { TerminalFooterKind } from './terminal-entry.type';
import { footerGlyph, spinnerFrames, terminalFooter } from './terminal-footer.module';
import { sessionEndedText } from './terminal-session.util';

/** What the status line shows for a live agent. */
export interface AgentStatusInput {
  /** The agent in the snapshot (undefined once it left the office). */
  agent: AgentInfo | undefined;
  /** The last snapshot of the agent seen by the window (tells the tool when the agent is gone). */
  last: AgentInfo | null;
  /** Every agent of the snapshot (a shell wait depends on the other ones). */
  agents: readonly AgentInfo[];
  now: number;
}

/** What the status line shows for a history session. */
export interface SessionStatusInput {
  session: RecentSession;
  /** Time of the newest entry received (the transcript may have grown since the listing). */
  lastEntryAt: number;
  now: number;
}

/** The time beside the status text, by state (the other states show none). */
const STATUS_TIME: Partial<Record<TerminalFooterKind, (since: number, now: number) => string>> = {
  working: (since, now) => `(${formatDuration(Math.max(0, now - since))})`,
  shell: (since, now) => formatElapsed(Math.max(0, now - since)),
  waiting: (since, now) => relativeTime(since, now),
};

/** The status line widgets and the spinner that animates them. */
export class TerminalStatus {
  /** The status line element. */
  readonly el: HTMLElement;
  private glyph: HTMLElement;
  private text: HTMLElement;
  private time: HTMLElement;
  private frames: readonly string[] = SPINNER;
  private timer: ReturnType<typeof setInterval> | null = null;
  private frame = 0;

  /** `refresh` redraws the line (the time beside the text moves on even without a new snapshot). */
  constructor(private refresh: () => void) {
    this.glyph = h('span', { class: 'ui-term__glyph', attrs: { 'aria-hidden': 'true' } });
    this.text = h('span', { class: 'ui-term__status-text' });
    this.time = h('span', { class: 'ui-term__status-time' });
    this.el = h('p', { class: 'ui-term__status' }, this.glyph, this.text, this.time);
  }

  /** Session of the history: time of the last activity. */
  renderSession(input: SessionStatusInput): void {
    const lastActivity = Math.max(input.session.lastAt, input.lastEntryAt);
    const text = sessionEndedText(lastActivity, input.now);
    this.stop();
    setVariant(this.el, 'is-', 'ended');
    setText(this.text, text);
    setTitle(this.el, `${text} (${formatDateTime(lastActivity)})`);
    setText(this.time, '');
    setHidden(this.time, true);
    setText(this.glyph, '■');
  }

  /** Live agent: what it is doing, for how long, with the spinner while it works. */
  renderAgent(input: AgentStatusInput): void {
    const provider = providerOf(input.agent ?? input.last);
    this.frames = spinnerFrames(provider);
    const footer = terminalFooter(input.agent, input.agents, input.now);
    setVariant(this.el, 'is-', footer.kind);
    setText(this.text, footer.text);
    setTitle(this.el, footer.text);
    const time = footer.since === undefined ? '' : (STATUS_TIME[footer.kind]?.(footer.since, input.now) ?? '');
    setText(this.time, time);
    setHidden(this.time, !time);
    if (footer.kind === 'working' && !prefersReducedMotion()) this.start();
    else {
      this.stop();
      setText(this.glyph, footerGlyph(footer.kind, provider));
    }
  }

  /** Stops the animation. */
  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private start(): void {
    if (this.timer) return;
    setText(this.glyph, this.frames[this.frame % this.frames.length]);
    this.timer = setInterval(() => {
      this.frame = (this.frame + 1) % (this.frames.length * SPINNER_FRAMES_PER_TICK);
      setText(this.glyph, this.frames[this.frame % this.frames.length]);
      // The time beside the text moves about once a second, even without a new snapshot.
      if (this.frame % SPINNER_FRAMES_PER_TICK === 0) this.refresh();
    }, SPINNER_MS);
  }
}
