// Estilos salvos do editor de personagem: o campo para guardar a aparência em edição como um estilo novo (a estrela) e o
// "armário", um painel que expande o diálogo à direita e mostra todos os estilos salvos, que se aplicam com um clique. A lista
// vem do servidor (net/styles.ts); aplicar um estilo é com quem usa (character-editor.ts), que sabe o corpo do agente e o
// rascunho.
import { PART_KEYS } from '../../../shared/appearance';
import { tr } from '../../../shared/i18n';
import { appearanceFromSeed, fitToOptions } from '../art/art.module';
import type { Appearance } from '../art/api.type';
import { deleteStyle, listStyles, saveStyle, type SavedStyle, type StyleBody } from '../net/styles.util';
import { createAvatar } from './avatar.component';
import { h, iconButton, setAttr, setHidden, setText } from './dom.component';
import { ICONS } from './icons.module';

const STYLE_NAME_MAX = 24;
let wardrobeSeq = 0;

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
  /** Seção do editor: o botão que abre o armário e o campo de salvar. */
  readonly el: HTMLElement;
  /** O armário: painel com todos os estilos. O editor o põe ao lado das peças e alarga o diálogo quando abre. */
  readonly wardrobe: HTMLElement;
  private grid: HTMLElement;
  private empty: HTMLElement;
  private openBtn: HTMLButtonElement;
  private openLabel: HTMLElement;
  private input: HTMLInputElement;
  private saveBtn: HTMLButtonElement;
  private message: HTMLElement;
  private styles: SavedStyle[] = [];
  private opened = false;

  /**
   * `current()` dá o que guardar (null = nada em edição); `onApply` aplica um estilo ao rascunho; `announce` fala com os
   * leitores de tela; `onToggle` avisa que o armário abriu ou fechou (o diálogo muda de largura).
   */
  constructor(
    private readonly current: () => Omit<StyleBody, 'name'> | null,
    private readonly onApply: (s: SavedStyle) => void,
    private readonly announce: (text: string) => void,
    private readonly onToggle: (open: boolean) => void,
  ) {
    const id = `ui-char-wardrobe-${++wardrobeSeq}`;
    this.grid = h('div', { class: 'ui-char__styles', role: 'list', attrs: { 'aria-label': tr('Estilos salvos') } });
    this.empty = h('p', { class: 'ui-muted ui-small', text: tr('Nenhum estilo salvo ainda. Monte um visual e toque na estrela.') });
    const close = iconButton(ICONS.close, tr('Fechar estilos salvos'), () => this.setOpen(false), 'ui-icon-btn--sm');
    this.wardrobe = h(
      'aside',
      { class: 'ui-char__wardrobe', hidden: true, attrs: { id, 'aria-label': tr('Estilos salvos') } },
      h('div', { class: 'ui-char__wardrobe-head' }, h('h3', { text: tr('Estilos salvos') }), close),
      this.empty,
      this.grid,
    );

    this.openLabel = h('span');
    const chevron = h('span');
    chevron.innerHTML = ICONS.chevronRight;
    this.openBtn = h('button', { class: 'ui-btn ui-char__open', type: 'button', attrs: { 'aria-expanded': 'false', 'aria-controls': id }, on: { click: () => this.setOpen(!this.opened) } }, this.openLabel, chevron);

    this.input = h('input', { class: 'ui-char__name', type: 'text', attrs: { maxlength: STYLE_NAME_MAX, autocomplete: 'off', spellcheck: 'false', placeholder: tr('Nome do estilo'), 'aria-label': tr('Nome do estilo') } });
    // Só a estrela em pixel (a ação é guardar o visual como favorito); o nome da ação fica no rótulo e na dica.
    this.saveBtn = iconButton(ICONS.starFilled, tr('Salvar estilo'), () => void this.save(), 'ui-char__style-btn');
    this.saveBtn.title = tr('Salvar estilo: guarda este visual para usar em outros agentes');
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
      this.openBtn,
      h('div', { class: 'ui-char__style-save' }, this.input, this.saveBtn),
      this.message,
    );
    this.renderLabel();
  }

  /** Busca a lista no servidor (ao abrir o editor). */
  async refresh(): Promise<void> {
    const res = await listStyles();
    if (typeof res === 'string') return this.say(res);
    this.say(null);
    this.styles = res;
    this.render();
  }

  /** Fecha o armário (ao abrir o editor de novo ou sair dele). */
  close(): void {
    this.setOpen(false);
  }

  private setOpen(open: boolean): void {
    if (open === this.opened) return;
    this.opened = open;
    setHidden(this.wardrobe, !open);
    setAttr(this.openBtn, 'aria-expanded', String(open));
    this.openBtn.classList.toggle('is-open', open);
    this.renderLabel();
    this.onToggle(open);
  }

  private renderLabel(): void {
    const n = this.styles.length;
    setText(this.openLabel, `${this.opened ? tr('Fechar estilos salvos') : tr('Abrir estilos salvos')}${n ? ` (${n})` : ''}`);
  }

  private render(): void {
    setHidden(this.empty, this.styles.length > 0);
    this.renderLabel();
    this.grid.replaceChildren(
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
    // O estilo novo aparece no armário: abre para mostrar onde ele foi parar.
    this.setOpen(true);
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
