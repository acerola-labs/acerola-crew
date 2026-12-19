// App version: the number in the top bar and the "About" section of the settings. The app does not look on the internet
// for a newer version: the version in use is the one in the server's package.json (meta.version).
import type { OfficeSnapshot } from '../../../shared/types.type';
import type { UiComponent, UiContext } from './context.type';
import { h, setAttr, setHidden, setText, setTitle } from './dom.component';
import { tr } from '../../../shared/i18n.module';

/** Shape of a semantic version ("1.2.3", optionally followed by a suffix). */
const SEMVER_PREFIX = /^\d+\.\d+\.\d+/;

/** Version in use, read from the live snapshot (in the timelapse and with ?mock=1 there is no real version). */
export function versionInfo(snapshot: OfficeSnapshot | null | undefined): { version: string } | null {
  const version = snapshot?.meta.version;
  if (!version || !SEMVER_PREFIX.test(version)) return null;
  return { version };
}

/** Version number in the top bar; opens the "About" section of the settings. */
export class VersionChip implements UiComponent {
  readonly el: HTMLButtonElement;
  private text: HTMLElement;

  constructor(private ctx: UiContext) {
    this.text = h('span', { class: 'ui-version__text' });
    this.el = h('button', { class: 'ui-version', type: 'button', hidden: true, on: { click: () => ctx.openAbout() } }, this.text);
  }

  render(): void {
    const info = versionInfo(this.ctx.store.liveSnapshot);
    setHidden(this.el, !info);
    if (!info) return;
    setText(this.text, `v${info.version}`);
    const title = tr('Crew v{0}. Clique para ver detalhes.', [info.version]);
    setTitle(this.el, title);
    setAttr(this.el, 'aria-label', title);
  }
}

/** "About" section of the settings. */
export class AboutGroup {
  readonly el: HTMLElement;
  private name: HTMLElement;

  constructor(private ctx: UiContext) {
    this.name = h('strong', { class: 'ui-about__version' });
    this.el = h(
      'div',
      { class: 'ui-set-group ui-about', attrs: { id: 'ui-about' } },
      h('h3', { text: tr('Sobre'), tabIndex: -1 }),
      h('div', { class: 'ui-about__head' }, h('span', { class: 'ui-about__name' }, 'Acerola Crew ', this.name)),
    );
  }

  render(): void {
    const info = versionInfo(this.ctx.store.liveSnapshot);
    setHidden(this.el, !info);
    if (info) setText(this.name, `v${info.version}`);
  }

  /** Scrolls to the section and highlights it for a moment (click on the version number). */
  highlight(): void {
    this.el.scrollIntoView({ block: 'nearest' });
    this.el.classList.remove('is-highlight');
    void this.el.offsetWidth;
    this.el.classList.add('is-highlight');
  }
}
