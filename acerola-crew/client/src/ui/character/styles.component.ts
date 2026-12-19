// Saved styles of the character editor: the field to keep the appearance being edited as a new style (the star) and the
// "wardrobe", a panel that widens the dialog to the right and shows every saved style, applied with a click. The list comes
// from the server (net/styles.util.ts); applying a style is up to the user of this module (character-editor.component.ts),
// which knows the agent's body and the draft.
import { PART_KEYS } from '../../../../shared/appearance/appearance.module';
import { tr } from '../../../../shared/i18n.module';
import { appearanceFromSeed, fitToOptions } from '../../art/art.module';
import type { Appearance } from '../../art/api.type';
import { deleteStyle, listStyles, saveStyle, type SavedStyle, type StyleBody } from '../../net/styles.util';
import { createAvatar } from '../avatar.component';
import { h, iconButton, setAttr, setHidden, setText } from '../dom.component';
import { ICONS } from '../icons/icons.module';

/** Longest name a saved style can have. */
const STYLE_NAME_MAX = 24;
let wardrobeSeq = 0;

/**
 * The style `style` applied to an agent with body `look`: the style's parts and colors over the appearance its seed rolls
 * (the agent's body does not change; whatever the style does not define stays as it is).
 */
export function applyStyle(style: SavedStyle, look: 'f' | 'm'): { seed: number; base: Appearance; draft: Appearance } {
  const styled: Appearance = { ...appearanceFromSeed(style.seed, { look: style.look }), ...style.parts };
  const base = appearanceFromSeed(style.seed, { look });
  const draft: Appearance = { ...base };
  for (const key of PART_KEYS) if (styled[key] !== undefined) draft[key] = styled[key] as never;
  return { seed: style.seed, base, draft: fitToOptions(draft) };
}

/** The wardrobe panel and the two parts the component updates later. */
interface WardrobeParts {
  root: HTMLElement;
  empty: HTMLElement;
  grid: HTMLElement;
}

/** The panel that lists every saved style, with its close button. */
function createWardrobe(id: string, onClose: () => void): WardrobeParts {
  const grid = h('div', { class: 'ui-char__styles', role: 'list', attrs: { 'aria-label': tr('Estilos salvos') } });
  const empty = h('p', { class: 'ui-muted ui-small', text: tr('Nenhum estilo salvo ainda. Monte um visual e toque na estrela.') });
  const close = iconButton(ICONS.close, tr('Fechar estilos salvos'), onClose, 'ui-icon-btn--sm');
  const root = h(
    'aside',
    { class: 'ui-char__wardrobe', hidden: true, attrs: { id, 'aria-label': tr('Estilos salvos') } },
    h('div', { class: 'ui-char__wardrobe-head' }, h('h3', { text: tr('Estilos salvos') }), close),
    empty,
    grid,
  );
  return { root, empty, grid };
}

/** The button that opens and closes the wardrobe, and the label inside it. */
function createToggle(id: string, onClick: () => void): { button: HTMLButtonElement; label: HTMLElement } {
  const label = h('span');
  const chevron = h('span');
  chevron.innerHTML = ICONS.chevronRight;
  const button = h(
    'button',
    { class: 'ui-btn ui-char__open', type: 'button', attrs: { 'aria-expanded': 'false', 'aria-controls': id }, on: { click: onClick } },
    label,
    chevron,
  );
  return { button, label };
}

/** The name field, the star button and the message line used to save the current look as a style. */
function createSaveField(onSave: () => void): { input: HTMLInputElement; button: HTMLButtonElement; message: HTMLElement } {
  const input = h('input', {
    class: 'ui-char__name',
    type: 'text',
    attrs: {
      maxlength: STYLE_NAME_MAX,
      autocomplete: 'off',
      spellcheck: 'false',
      placeholder: tr('Nome do estilo'),
      'aria-label': tr('Nome do estilo'),
    },
  });
  // Only the pixel star (the action is keeping the look as a favorite); the action's name stays in the label and the tip.
  const button = iconButton(ICONS.starFilled, tr('Salvar estilo'), onSave, 'ui-char__style-btn');
  button.title = tr('Salvar estilo: guarda este visual para usar em outros agentes');
  const message = h('p', { class: 'ui-char__error', role: 'status', hidden: true });
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    // Enter here saves the style, not the character (the dialog saves the character on Enter in the name field).
    event.preventDefault();
    event.stopPropagation();
    onSave();
  });
  return { input, button, message };
}

/** What the user can do with one saved style in the wardrobe. */
interface StyleItemActions {
  apply(): void;
  remove(): void;
}

/** One wardrobe entry: the avatar with the name (applies the style) and the delete button. */
function createStyleItem(style: SavedStyle, actions: StyleItemActions): HTMLElement {
  const apply = h(
    'button',
    { class: 'ui-char__style', type: 'button', title: tr('Usar o estilo {0}', [style.name]), on: { click: actions.apply } },
    createAvatar({ seed: style.seed, look: style.look, kind: 'main', parts: style.parts }, 'md'),
    h('span', { class: 'ui-char__style-name', text: style.name }),
  );
  const remove = iconButton(ICONS.close, tr('Apagar o estilo {0}', [style.name]), actions.remove, 'ui-icon-btn--sm ui-char__style-del');
  return h('div', { class: 'ui-char__style-item', role: 'listitem' }, apply, remove);
}

/** Saved styles of the editor: the "open the wardrobe" button and the save field, plus the wardrobe panel itself. */
export class CharacterStyles {
  /** Editor section: the button that opens the wardrobe and the save field. */
  readonly el: HTMLElement;
  /** The wardrobe: panel with all the styles. The editor puts it beside the parts and widens the dialog when it opens. */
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
   * `current()` gives what to save (null = nothing being edited); `onApply` applies a style to the draft; `announce` talks
   * to screen readers; `onToggle` says the wardrobe opened or closed (the dialog changes width).
   */
  constructor(
    private readonly current: () => Omit<StyleBody, 'name'> | null,
    private readonly onApply: (style: SavedStyle) => void,
    private readonly announce: (text: string) => void,
    private readonly onToggle: (open: boolean) => void,
  ) {
    const id = `ui-char-wardrobe-${++wardrobeSeq}`;
    const wardrobe = createWardrobe(id, () => this.setOpen(false));
    this.wardrobe = wardrobe.root;
    this.empty = wardrobe.empty;
    this.grid = wardrobe.grid;
    const toggle = createToggle(id, () => this.setOpen(!this.opened));
    this.openBtn = toggle.button;
    this.openLabel = toggle.label;
    const field = createSaveField(() => void this.save());
    this.input = field.input;
    this.saveBtn = field.button;
    this.message = field.message;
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

  /** Fetches the list from the server (when the editor opens). */
  async refresh(): Promise<void> {
    const result = await listStyles();
    if (typeof result === 'string') return this.say(result);
    this.say(null);
    this.styles = result;
    this.render();
  }

  /** Closes the wardrobe (when the editor opens again or is left). */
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
    const count = this.styles.length;
    setText(this.openLabel, `${this.opened ? tr('Fechar estilos salvos') : tr('Abrir estilos salvos')}${count ? ` (${count})` : ''}`);
  }

  private render(): void {
    setHidden(this.empty, this.styles.length > 0);
    this.renderLabel();
    this.grid.replaceChildren(
      ...this.styles.map((style) => createStyleItem(style, { apply: () => this.onApply(style), remove: () => void this.remove(style) })),
    );
  }

  private async save(): Promise<void> {
    const body = this.current();
    const name = this.input.value.trim();
    if (!body) return;
    if (!name) return this.say(tr('Dê um nome ao estilo.'));
    this.saveBtn.disabled = true;
    const result = await saveStyle({ ...body, name });
    this.saveBtn.disabled = false;
    if (typeof result === 'string') return this.say(result);
    this.say(null);
    this.input.value = '';
    this.styles.push(result);
    this.render();
    // The new style shows in the wardrobe: open it to show where it went.
    this.setOpen(true);
    this.announce(tr('Estilo salvo: {0}.', [result.name]));
  }

  private async remove(style: SavedStyle): Promise<void> {
    const error = await deleteStyle(style.id);
    if (error) return this.say(error);
    this.say(null);
    this.styles = this.styles.filter((saved) => saved.id !== style.id);
    this.render();
    this.announce(tr('Estilo apagado: {0}.', [style.name]));
  }

  private say(message: string | null): void {
    setText(this.message, message ?? '');
    setHidden(this.message, !message);
  }
}
