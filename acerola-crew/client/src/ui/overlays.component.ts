// State layers: loading splash, empty office and lost-connection banner.
import type { UiComponent, UiContext } from './context.type';
import { h, prefersReducedMotion, setHidden, setText } from './dom.component';
import { FALLBACK_MARK } from './icons/icons.module';
import { emptyOfficeHint } from './provider.module';
import { wordmark } from './widgets.component';
import { tr } from '../../../shared/i18n.module';

/** How long without a connection before the notice shows. */
const DISCONNECTED_BANNER_MS = 8_000;
/** The splash text and the banner countdown are re-evaluated at this interval, even without new events. */
const REEVALUATE_MS = 1_000;
/** The splash fades out for this long before it leaves the DOM. */
const SPLASH_FADE_MS = 600;
/** Slack added to the banner timer so it fires just after the deadline. */
const BANNER_TIMER_SLACK_MS = 50;
/** A custom logo larger than this (wider than the pixel-art 4x brand mark) is drawn smooth, without jagged edges. */
const SMOOTH_LOGO_MIN_WIDTH = 128;
const SPLASH_LOGO_SIZE = 64;

function brandMark(size: number): HTMLElement {
  const mark = h('span', { class: 'ui-brand__mark' });
  const img = h('img', { attrs: { src: '/assets/brand/logo-mark@4x.png', alt: '', width: size, height: size, draggable: 'false' } });
  img.addEventListener('error', () => {
    mark.innerHTML = FALLBACK_MARK;
  });
  // Custom logo (larger than the pixel-art 4x brand mark): smooth drawing, without jagged edges.
  img.addEventListener('load', () => img.classList.toggle('is-smooth', img.naturalWidth > SMOOTH_LOGO_MIN_WIDTH));
  mark.append(img);
  return mark;
}

/** What the splash says while the first snapshot has not arrived. */
function splashText(waitedMs: number, connection: string): string {
  if (waitedMs > DISCONNECTED_BANNER_MS)
    return tr('O servidor do Crew não responde. Confira se ele está rodando (npm run dev ou npm start); seguimos tentando.');
  if (connection === 'closed') return tr('Não foi possível conectar ao servidor do Crew. Tentando de novo…');
  return tr('Conectando ao escritório…');
}

/** Full-screen loading layer, shown until the first snapshot arrives. */
export class Splash implements UiComponent {
  readonly el: HTMLElement;
  private text: HTMLElement;
  private done = false;
  private readonly startedAt = performance.now();
  private tick: ReturnType<typeof setTimeout> | null = null;

  constructor(private ctx: UiContext) {
    this.text = h('p', { class: 'ui-splash__text', text: tr('Conectando ao escritório…') });
    this.el = h(
      'div',
      { class: 'ui-splash', role: 'status', attrs: { 'aria-live': 'polite' } },
      h(
        'div',
        { class: 'ui-splash__inner' },
        brandMark(SPLASH_LOGO_SIZE),
        wordmark('ui-splash__name'),
        this.text,
        h('span', { class: 'ui-splash__bar' }),
      ),
    );
  }

  render(): void {
    if (this.done) return;
    const { store } = this.ctx;
    if (store.snapshot) {
      this.done = true;
      this.el.classList.add('is-hidden');
      const remove = () => this.el.remove();
      if (prefersReducedMotion()) remove();
      else setTimeout(remove, SPLASH_FADE_MS);
      return;
    }
    setText(this.text, splashText(performance.now() - this.startedAt, store.connection));
    // Re-evaluates the text even without new events.
    this.tick ??= setTimeout(() => {
      this.tick = null;
      this.ctx.invalidate();
    }, REEVALUATE_MS);
  }
}

/** Connected and without any session: the "empty office" card shows (and the panels do not repeat the notice). */
export function officeIsEmpty(ctx: UiContext): boolean {
  const { store } = ctx;
  const snapshot = store.snapshot;
  const connected = store.connection === 'open' || store.connection === 'mock';
  // In the timelapse, a moment with nobody is not "open Claude Code (or Codex)".
  return connected && !store.replaying && !!snapshot && snapshot.agents.length === 0 && snapshot.rooms.length === 0;
}

/** Center card of the empty office, with an offer to start the demo. */
export class EmptyState implements UiComponent {
  readonly el: HTMLElement;
  private hint: HTMLElement;
  private demoButton: HTMLButtonElement;
  private busy = false;

  constructor(private ctx: UiContext) {
    const art = h('div', { class: 'ui-empty__art', attrs: { 'aria-hidden': 'true' } });
    const img = h('img', { attrs: { src: '/assets/illustrations/empty-office.png', alt: '', draggable: 'false' } });
    img.addEventListener('error', () => {
      img.remove();
      art.classList.add('is-css');
      // CSS illustration: empty desk, switched-off monitor, plant and lamp.
      art.append(
        h('span', { class: 'ui-empty__lamp' }),
        h('span', { class: 'ui-empty__monitor' }),
        h('span', { class: 'ui-empty__desk' }),
        h('span', { class: 'ui-empty__chair' }),
        h('span', { class: 'ui-empty__plant' }),
      );
    });
    art.append(img);
    this.hint = h('p', { class: 'ui-empty__text' });
    this.demoButton = h('button', {
      class: 'ui-btn ui-btn--primary',
      type: 'button',
      text: tr('Ver demonstração'),
      on: { click: () => void this.startDemo() },
    });
    this.el = h(
      'section',
      { class: 'ui-empty', hidden: true, attrs: { 'aria-labelledby': 'ui-empty-title' } },
      art,
      h('h2', { class: 'ui-empty__title', text: tr('O escritório está vazio'), attrs: { id: 'ui-empty-title' } }),
      this.hint,
      this.demoButton,
    );
  }

  render(): void {
    const { store } = this.ctx;
    const snapshot = store.snapshot;
    const show = officeIsEmpty(this.ctx);
    setHidden(this.el, !show);
    if (!show || !snapshot) return;
    setText(this.hint, emptyOfficeHint(snapshot.accounts));
    this.demoButton.disabled = this.busy;
    setHidden(this.demoButton, store.mock);
  }

  private async startDemo(): Promise<void> {
    this.busy = true;
    this.ctx.invalidate();
    try {
      const started = await this.ctx.store.setDemo(true);
      if (!started) this.ctx.announce(tr('Não foi possível ligar a demonstração.'));
    } catch {
      this.ctx.announce(tr('Não foi possível falar com o servidor.'));
    } finally {
      this.busy = false;
      this.ctx.invalidate();
    }
  }
}

/** Notice shown when the server has been unreachable for a while, with the countdown to the next attempt. */
export class ConnectionBanner implements UiComponent {
  readonly el: HTMLElement;
  private since: number | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private text: HTMLElement;
  private retry: HTMLElement;

  constructor(private ctx: UiContext) {
    this.text = h('span');
    this.retry = h('span', { class: 'ui-banner__retry' });
    // The automatic reconnection (with growing waits) lives in the store; the button only brings the next attempt forward.
    const retryButton = h('button', {
      class: 'ui-btn ui-btn--sm',
      type: 'button',
      text: tr('Tentar agora'),
      on: { click: () => ctx.store.reconnectNow() },
    });
    this.el = h(
      'div',
      { class: 'ui-banner', role: 'alert', hidden: true },
      h('span', { class: 'ui-banner__dot', attrs: { 'aria-hidden': 'true' } }),
      h('span', { class: 'ui-banner__text' }, this.text, this.retry),
      retryButton,
    );
  }

  render(): void {
    const { store } = this.ctx;
    const down = store.connection === 'connecting' || store.connection === 'closed';
    if (!down) {
      this.since = null;
      if (this.timer) clearTimeout(this.timer);
      this.timer = null;
      setHidden(this.el, true);
      return;
    }
    this.since ??= Date.now();
    const elapsed = Date.now() - this.since;
    if (elapsed < DISCONNECTED_BANNER_MS) {
      this.renderAgainIn(DISCONNECTED_BANNER_MS - elapsed + BANNER_TIMER_SLACK_MS);
      return;
    }
    this.showNotice();
    // Updates the countdown every second while the notice is open.
    this.renderAgainIn(REEVALUATE_MS);
  }

  private showNotice(): void {
    const { store } = this.ctx;
    setText(
      this.text,
      store.snapshot
        ? tr('Sem conexão com o servidor do Crew há algum tempo. O escritório mostra o último estado conhecido.')
        : tr('O servidor do Crew não responde. Confira se ele está rodando (npm run dev ou npm start).'),
    );
    const nextRetryAt = store.nextRetryAt;
    const seconds = nextRetryAt === null ? 0 : Math.max(1, Math.ceil((nextRetryAt - Date.now()) / 1000));
    setText(this.retry, nextRetryAt === null ? tr(' Tentando reconectar…') : tr(' Nova tentativa em {0} s.', [seconds]));
    setHidden(this.el, false);
  }

  /** Asks for a new render after `delayMs`, unless one is already scheduled. */
  private renderAgainIn(delayMs: number): void {
    this.timer ??= setTimeout(() => {
      this.timer = null;
      this.ctx.invalidate();
    }, delayMs);
  }
}
