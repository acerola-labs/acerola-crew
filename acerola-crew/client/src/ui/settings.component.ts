// Settings (popover): office options, notices, demo mode and About (version).
import type { UiComponent, UiContext } from './context.type';
import { h, iconButton, setAttr, setHidden, setText } from './dom.component';
import { ICONS } from './icons.module';
import { notificationState, type NotificationState, type Notifier } from './notify.component';
import type { UiPrefs } from './prefs.module';
import { switchRow, type SwitchRefs } from './settings-controls.component';
import { EnginesSettingsGroup } from './settings-engines.component';
import { savedLanguage } from './settings-language.module';
import { createLookSegments, createOfficeSegments, type Segments } from './settings-segments.component';
import { SoundSettingsGroup } from './settings-sound.component';
import type { SoundControl } from './sound.component';
import { AboutGroup } from './version.component';
import { tr } from '../../../shared/i18n.module';

export { segmented, switchRow } from './settings-controls.component';

type BoolPref = { [K in keyof UiPrefs]: UiPrefs[K] extends boolean ? K : never }[keyof UiPrefs];
type SwitchKey = BoolPref | 'demo';

/** Distance between the anchor button and the popover, in px. */
const ANCHOR_GAP_PX = 16;
/** Closest the popover gets to the right edge of the window. */
const EDGE_MARGIN_PX = 8;

/** The hint under the browser-notifications switch for each permission state. */
const NOTIFICATION_HINT: Record<NotificationState, () => string> = {
  unsupported: () => tr('Este navegador não oferece notificações.'),
  denied: () => tr('Bloqueadas pelo navegador: libere nas permissões do site.'),
  default: () => tr('Avisa quando alguém precisa de você e a aba está em segundo plano.'),
  granted: () => tr('Avisa quando alguém precisa de você e a aba está em segundo plano.'),
};

/** The settings popover: switches, segmented choices, sound, tools, language, demo mode and About. */
export class SettingsPopover implements UiComponent {
  readonly el: HTMLElement;
  private switches = new Map<SwitchKey, SwitchRefs>();
  private segments: Segments;
  private soundGroup: SoundSettingsGroup;
  private enginesGroup: EnginesSettingsGroup;
  private demoGroup: HTMLElement;
  private about: AboutGroup;
  private demoBusy = false;
  private anchor: HTMLElement | null = null;

  constructor(
    private ctx: UiContext,
    private notifier: Notifier,
    sound: SoundControl,
  ) {
    this.segments = { ...createOfficeSegments(ctx), ...createLookSegments(ctx) };
    this.soundGroup = new SoundSettingsGroup(ctx, sound);
    this.enginesGroup = new EnginesSettingsGroup(ctx);
    this.demoGroup = h(
      'div',
      { class: 'ui-set-group' },
      h('h3', { text: tr('Dados') }),
      this.addSwitch(
        'demo',
        tr('Modo demonstração'),
        tr('Coloca agentes fictícios no escritório, junto com os reais.'),
        () => void this.toggleDemo(),
      ),
    );
    this.about = new AboutGroup(ctx);

    this.el = this.createPopover();
    this.el.addEventListener('toggle', () => {
      this.anchor?.setAttribute('aria-expanded', String(this.isOpen));
      this.syncRootClass();
      if (this.isOpen) this.render();
    });
  }

  private createPopover(): HTMLElement {
    const close = iconButton(ICONS.close, tr('Fechar configurações'), () => this.hide(), 'ui-icon-btn--sm');
    return h(
      'div',
      {
        class: 'ui-popover ui-settings',
        role: 'dialog',
        tabIndex: -1,
        attrs: { 'aria-label': tr('Configurações'), id: 'ui-settings', popover: 'auto' },
      },
      h('div', { class: 'ui-popover__head' }, h('h2', { text: tr('Configurações') }), close),
      h('div', { class: 'ui-set-group' }, h('h3', { text: tr('Aparência') }), this.segments.theme.row),
      this.createOfficeGroup(),
      this.createNoticesGroup(),
      this.soundGroup.el,
      this.enginesGroup.el,
      h('div', { class: 'ui-set-group' }, h('h3', { text: tr('Idioma') }), this.segments.language.row),
      this.demoGroup,
      this.about.el,
    );
  }

  /** Builds a switch row and remembers it so `render` can update it. */
  private addSwitch(key: SwitchKey, label: string, hint: string, onToggle: () => void): HTMLElement {
    const refs = switchRow(label, hint, onToggle);
    this.switches.set(key, refs);
    return refs.row;
  }

  /** The handler of a switch that just flips a boolean preference. */
  private flip(key: BoolPref): () => void {
    return () => this.ctx.updatePrefs({ [key]: !this.ctx.prefs[key] } as Partial<UiPrefs>);
  }

  private createOfficeGroup(): HTMLElement {
    const { bubbles, liveliness, daylight, coreLayout } = this.segments;
    return h(
      'div',
      { class: 'ui-set-group' },
      h('h3', { text: tr('Escritório') }),
      this.addSwitch('showNames', tr('Mostrar nomes'), tr('Etiqueta com o nome acima de cada personagem.'), this.flip('showNames')),
      bubbles.row,
      liveliness.row,
      daylight.row,
      coreLayout.row,
      this.addSwitch(
        'powerSave',
        tr('Economia de energia'),
        tr(
          'Escritório sempre a 10 quadros por segundo (5 com a janela sem foco), mesmo com gente andando, e cenário em resolução menor. Menos CPU e bateria; quem anda fica um pouco aos saltos.',
        ),
        this.flip('powerSave'),
      ),
    );
  }

  private createNoticesGroup(): HTMLElement {
    return h(
      'div',
      { class: 'ui-set-group' },
      h('h3', { text: tr('Avisos') }),
      this.addSwitch(
        'browserNotifications',
        tr('Notificações do navegador'),
        tr('Avisa quando alguém precisa de você e a aba está em segundo plano.'),
        () => void this.toggleNotifications(),
      ),
      this.addSwitch(
        'quotaAlerts',
        tr('Avisos de limite de uso'),
        tr('Avisa uma vez quando uma janela de 5 h ou da semana chega a 80% e a 95% (por conta, até reiniciar).'),
        this.flip('quotaAlerts'),
      ),
    );
  }

  get isOpen(): boolean {
    try {
      return this.el.matches(':popover-open');
    } catch {
      return this.el.classList.contains('is-open');
    }
  }

  toggle(anchor: HTMLElement): void {
    this.anchor = anchor;
    if (this.isOpen) return this.hide();
    const anchorBox = anchor.getBoundingClientRect();
    const barBottom = document.querySelector('.ui-topbar')?.getBoundingClientRect().bottom ?? 0;
    this.el.style.top = `${Math.round(Math.max(anchorBox.bottom, barBottom) + ANCHOR_GAP_PX)}px`;
    this.el.style.right = `${Math.max(EDGE_MARGIN_PX, Math.round(innerWidth - anchorBox.right - 4))}px`;
    if (typeof this.el.showPopover === 'function') this.el.showPopover();
    else this.el.classList.add('is-open');
    anchor.setAttribute('aria-expanded', 'true');
    this.syncRootClass();
    // Moves the focus into the popover (without a focus ring on a specific control).
    this.el.focus();
  }

  /** Opens (if closed) and goes to the "About" section. */
  showAbout(anchor: HTMLElement): void {
    if (!this.isOpen) this.toggle(anchor);
    this.render();
    requestAnimationFrame(() => this.about.highlight());
  }

  hide(): void {
    if (typeof this.el.hidePopover === 'function' && this.isOpen) this.el.hidePopover();
    this.el.classList.remove('is-open');
    this.anchor?.setAttribute('aria-expanded', 'false');
    this.syncRootClass();
  }

  /** With the popover open, the notices fold away (they do not show behind or beside it). */
  private syncRootClass(): void {
    this.ctx.root.classList.toggle('has-popover', this.isOpen);
  }

  render(): void {
    const prefs = this.ctx.prefs;
    for (const [key, refs] of this.switches) {
      const isOn = key === 'demo' ? !!this.ctx.store.liveSnapshot?.meta.demo : prefs[key];
      setAttr(refs.btn, 'aria-checked', String(isOn));
      refs.btn.disabled = key === 'demo' && this.demoBusy;
    }
    const { bubbles, liveliness, daylight, theme, coreLayout, language } = this.segments;
    bubbles.set(prefs.bubbles);
    liveliness.set(prefs.liveliness);
    daylight.set(prefs.daylight);
    theme.set(prefs.theme);
    coreLayout.set(prefs.coreLayout);
    language.set(savedLanguage());
    this.soundGroup.render();
    this.enginesGroup.render();
    setHidden(this.demoGroup, this.ctx.store.mock);
    this.about.render();
    this.renderNotificationSwitch();
  }

  private renderNotificationSwitch(): void {
    const refs = this.switches.get('browserNotifications')!;
    const state = notificationState();
    setText(refs.hint, NOTIFICATION_HINT[state]());
    refs.btn.disabled = state === 'unsupported';
  }

  private async toggleNotifications(): Promise<void> {
    if (this.ctx.prefs.browserNotifications) {
      this.ctx.updatePrefs({ browserNotifications: false });
      return;
    }
    const state = await this.notifier.enableBrowserNotifications();
    this.ctx.updatePrefs({ browserNotifications: state === 'granted' });
    if (state === 'denied') this.ctx.announce(tr('Notificações bloqueadas pelo navegador.'));
  }

  private async toggleDemo(): Promise<void> {
    if (this.demoBusy) return;
    this.demoBusy = true;
    this.render();
    const enable = !this.ctx.store.snapshot?.meta.demo;
    try {
      const changed = await this.ctx.store.setDemo(enable);
      this.ctx.announce(
        changed
          ? enable
            ? tr('Modo demonstração ligado.')
            : tr('Modo demonstração desligado.')
          : tr('Não foi possível mudar o modo demonstração.'),
      );
    } catch {
      this.ctx.announce(tr('Não foi possível falar com o servidor.'));
    } finally {
      this.demoBusy = false;
      this.ctx.invalidate();
    }
  }
}
