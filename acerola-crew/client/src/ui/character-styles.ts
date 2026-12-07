// Estilos salvos do editor de personagem: a coluna "Estilos salvos" (miniaturas que se aplicam com um clique) e o campo
// para guardar a aparência em edição como um estilo novo. A lista vem do servidor (net/styles.ts); aplicar um estilo é
// com quem usa (character-editor.ts), que sabe o corpo do agente e o rascunho.
import { PART_KEYS } from '../../../shared/appearance';
import { tr } from '../../../shared/i18n';
import { appearanceFromSeed, fitToOptions } from '../art/art.module';
import type { Appearance } from '../art/api';
import { deleteStyle, listStyles, saveStyle, type SavedStyle, type StyleBody } from '../net/styles';
import { createAvatar } from './avatar';
import { h, iconButton, setHidden, setText } from './dom';
import { ICONS } from './icons';

const STYLE_NAME_MAX = 24;

/**
 * O estilo `s` aplicado a um agente de corpo `look`: as peças e cores do estilo sobre a aparência que a seed dele sorteia
 * (o corpo do agente não muda; o que o estilo não define fica como está).
 */
export function applyStyle(s: SavedStyle, look: 'f' | 'm'): { seed: number; base: Appearance; draft: Appearance } {
  const styled: Appearance = { ...appearanceFromSeed(s.seed, { look: s.look }), ...s.parts };
  const base = appearanceFromSeed(s.seed, { look });
  const draft: Appearance = { ...base };
  for (const k of PART_KEYS) if (styled[k] !== undefined) draft[k] = styled[k] as never;
  return { seed: s.seed, base, draft: fitToOptions(draft) };
}

export class CharacterStyles {
  readonly el: HTMLElement;
  private list: HTMLElement;
  private empty: HTMLElement;
  private input: HTMLInputElement;
  private saveBtn: HTMLButtonElement;
  private message: HTMLElement;
  private styles: SavedStyle[] = [];

  /**
   * `current()` dá o que guardar (null = nada em edição); `onApply` aplica um estilo ao rascunho; `announce` fala com os
   * leitores de tela.
   */
  constructor(
    private readonly current: () => Omit<StyleBody, 'name'> | null,
    private readonly onApply: (s: SavedStyle) => void,
    private readonly announce: (text: string) => void,
  ) {
    this.list = h('div', { class: 'ui-char__styles', role: 'list', attrs: { 'aria-label': tr('Estilos salvos') } });
    this.empty = h('p', { class: 'ui-muted ui-small', text: tr('Nenhum estilo salvo ainda.') });
    this.input = h('input', { class: 'ui-char__name', type: 'text', attrs: { maxlength: STYLE_NAME_MAX, autocomplete: 'off', spellcheck: 'false', placeholder: tr('Nome do estilo'), 'aria-label': tr('Nome do estilo') } });
    this.saveBtn = h('button', { class: 'ui-btn ui-btn--sm', type: 'button', text: tr('Salvar estilo'), title: tr('Guarda este visual para usar em outros agentes'), on: { click: () => void this.save() } });
    this.message = h('p', { class: 'ui-char__error', role: 'status', hidden: true });
    this.input.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Enter') return;
      // Enter aqui salva o estilo, não o personagem (o diálogo salva o personagem no Enter do campo de nome).
      ev.preventDefault();
      ev.stopPropagation();
      void this.save();
    });
    this.el = h(
      'fieldset',
      { class: 'ui-char__group ui-char__styles-box' },
      h('legend', { text: tr('Estilos salvos') }),
      this.list,
      this.empty,
      h('div', { class: 'ui-char__style-save' }, this.input, this.saveBtn),
      this.message,
    );
  }

  /** Busca a lista no servidor (ao abrir o editor). */
  async refresh(): Promise<void> {
    const res = await listStyles();
    if (typeof res === 'string') return this.say(res);
    this.say(null);
    this.styles = res;
    this.render();
  }

  private render(): void {
    setHidden(this.empty, this.styles.length > 0);
    this.list.replaceChildren(
      ...this.styles.map((s) => {
        const apply = h(
          'button',
          { class: 'ui-char__style', type: 'button', title: tr('Usar o estilo {0}', [s.name]), on: { click: () => this.onApply(s) } },
          createAvatar({ seed: s.seed, look: s.look, kind: 'main', parts: s.parts }, 'md'),
          h('span', { class: 'ui-char__style-name', text: s.name }),
        );
        const del = iconButton(ICONS.close, tr('Apagar o estilo {0}', [s.name]), () => void this.remove(s), 'ui-icon-btn--sm ui-char__style-del');
        return h('div', { class: 'ui-char__style-item', role: 'listitem' }, apply, del);
      }),
    );
  }

  private async save(): Promise<void> {
    const body = this.current();
    const name = this.input.value.trim();
    if (!body) return;
    if (!name) return this.say(tr('Dê um nome ao estilo.'));
    this.saveBtn.disabled = true;
    const res = await saveStyle({ ...body, name });
    this.saveBtn.disabled = false;
    if (typeof res === 'string') return this.say(res);
    this.say(null);
    this.input.value = '';
    this.styles.push(res);
    this.render();
    this.announce(tr('Estilo salvo: {0}.', [res.name]));
  }

  private async remove(s: SavedStyle): Promise<void> {
    const err = await deleteStyle(s.id);
    if (err) return this.say(err);
    this.say(null);
    this.styles = this.styles.filter((x) => x.id !== s.id);
    this.render();
    this.announce(tr('Estilo apagado: {0}.', [s.name]));
  }

  private say(message: string | null): void {
    setText(this.message, message ?? '');
    setHidden(this.message, !message);
  }
}
