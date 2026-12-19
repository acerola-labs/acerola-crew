// "Sounds" group of the settings: master switch, master volume and categories.
import { SOUND_CATEGORIES, type SoundCategory, type SoundKind } from '../../audio/scheduler.module';
import type { UiContext } from '../context.type';
import { h, setAttr, setText } from '../dom.component';
import type { SoundControl } from '../sound.component';
import { tr } from '../../../../shared/i18n.module';

/** Id of the label that names the master switch (for aria-labelledby). */
const MASTER_LABEL_ID = 'ui-snd-master';
/** Volume slider: bounds and step, in percent. */
const VOLUME_MAX = 100;
const VOLUME_STEP = 5;

/** How each sound category is shown in the settings: name, hint and the sample played when it is switched on. */
const CATEGORY_UI: Readonly<Record<SoundCategory, { label: string; hint: string; sample: SoundKind }>> = {
  alerts: { label: tr('Avisos'), hint: tr('Sino quando alguém precisa de você; estalo quando uma tarefa termina.'), sample: 'chime' },
  keys: { label: tr('Teclado'), hint: tr('Digitação baixinha de quem trabalha nas salas à vista.'), sample: 'keys' },
  elevator: { label: tr('Elevador'), hint: tr('"Ding" quando alguém chega ou vai embora.'), sample: 'elevator' },
  social: { label: tr('Rodas'), hint: tr('Pingue-pongue e fliperama no lounge.'), sample: 'pingpong' },
};

/** The "Sounds" group: switch, volume slider and one chip per sound category. */
export class SoundSettingsGroup {
  readonly el: HTMLElement;
  private master: HTMLButtonElement;
  private volume: HTMLInputElement;
  private volumeOut: HTMLElement;
  private chips = new Map<SoundCategory, HTMLButtonElement>();
  private details: HTMLElement;

  constructor(
    private ctx: UiContext,
    private sound: SoundControl,
  ) {
    this.master = this.createMasterSwitch();
    this.volumeOut = h('span', { class: 'ui-snd__value', attrs: { 'aria-hidden': 'true' } });
    this.volume = this.createVolumeSlider();
    this.details = this.createDetails(this.createCategoryChips());
    this.el = h(
      'div',
      { class: 'ui-set-group ui-snd' },
      h('h3', { text: tr('Sons') }),
      h(
        'div',
        { class: 'ui-set' },
        h(
          'div',
          { class: 'ui-set__text' },
          h('span', { class: 'ui-set__label', text: tr('Sons do escritório'), attrs: { id: MASTER_LABEL_ID } }),
          h('span', {
            class: 'ui-set__hint',
            text: tr('Sintetizados no navegador e baixinhos. Com a aba oculta, só o sino de "precisa de você".'),
          }),
        ),
        this.master,
      ),
      this.details,
    );
  }

  private createMasterSwitch(): HTMLButtonElement {
    const master = h(
      'button',
      { class: 'ui-switch', type: 'button', role: 'switch', attrs: { 'aria-checked': 'false', 'aria-labelledby': MASTER_LABEL_ID } },
      h('span', { class: 'ui-switch__knob' }),
    );
    master.addEventListener('click', () => {
      const enabled = !this.ctx.prefs.sound;
      this.ctx.updatePrefs({ sound: enabled });
      if (enabled) this.sound.preview('pop');
    });
    return master;
  }

  private createVolumeSlider(): HTMLInputElement {
    const volume = h('input', {
      class: 'ui-snd__range',
      type: 'range',
      attrs: { min: 0, max: VOLUME_MAX, step: VOLUME_STEP, 'aria-label': tr('Volume dos sons') },
    });
    volume.addEventListener('input', () => {
      this.ctx.updatePrefs({ sounds: { ...this.ctx.prefs.sounds, volume: Number(volume.value) / VOLUME_MAX } });
      setText(this.volumeOut, `${volume.value}%`);
    });
    // Sample when the control is released (not at every step of the drag).
    volume.addEventListener('change', () => this.sound.preview('pop'));
    return volume;
  }

  private createCategoryChips(): HTMLElement {
    const row = h('div', { class: 'ui-snd__chips', role: 'group', attrs: { 'aria-label': tr('Categorias de som') } });
    for (const category of SOUND_CATEGORIES) {
      const view = CATEGORY_UI[category];
      const chip = h('button', {
        class: 'ui-snd__chip',
        type: 'button',
        text: view.label,
        title: view.hint,
        attrs: { 'aria-pressed': 'true' },
      });
      chip.addEventListener('click', () => {
        const enabled = !this.ctx.prefs.sounds[category];
        this.ctx.updatePrefs({ sounds: { ...this.ctx.prefs.sounds, [category]: enabled } });
        if (enabled) this.sound.preview(view.sample);
      });
      this.chips.set(category, chip);
      row.append(chip);
    }
    return row;
  }

  private createDetails(chipRow: HTMLElement): HTMLElement {
    return h(
      'div',
      { class: 'ui-snd__details' },
      h('div', { class: 'ui-set ui-snd__vol' }, h('span', { class: 'ui-set__label', text: tr('Volume') }), this.volume, this.volumeOut),
      h(
        'div',
        { class: 'ui-set ui-set--stack' },
        h('span', { class: 'ui-set__label', text: tr('Tocar') }),
        chipRow,
        h('span', {
          class: 'ui-set__hint',
          text: tr(
            'Avisos: sino e estalo · Teclado: quem digita nas salas à vista · Elevador: chegadas e saídas · Rodas: pingue-pongue e fliperama.',
          ),
        }),
      ),
    );
  }

  render(): void {
    const prefs = this.ctx.prefs;
    setAttr(this.master, 'aria-checked', String(prefs.sound));
    const percent = String(Math.round(prefs.sounds.volume * VOLUME_MAX));
    if (document.activeElement !== this.volume && this.volume.value !== percent) this.volume.value = percent;
    setText(this.volumeOut, `${this.volume.value}%`);
    this.volume.disabled = !prefs.sound;
    for (const [category, chip] of this.chips) {
      setAttr(chip, 'aria-pressed', String(prefs.sounds[category]));
      chip.disabled = !prefs.sound;
    }
    this.details.classList.toggle('is-off', !prefs.sound);
  }
}
