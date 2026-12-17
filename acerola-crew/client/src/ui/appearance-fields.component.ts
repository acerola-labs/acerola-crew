// Character parts (skin, hair and style, eyes, clothes, trousers, shoes, accessory, beard) with the full-body preview: the
// core of the character editor, used in the agent drawer (character-editor.component.ts) and in the Crew World character
// (world/settings-world.ts). Whoever uses it keeps the name, saves and decides what to send; here only the look is chosen.
import type { PartKey } from '../../../shared/appearance/appearance.module';
import { characterSprite, editorOptions, fitToOptions } from '../art/art.module';
import type { Appearance } from '../art/api.type';
import { createEditorRow } from './appearance-row.component';
import { EDITOR_GROUPS, rowVisible } from './character/model.module';
import { h } from './dom.component';
import { tr } from '../../../shared/i18n.module';

/** Screen pixels per character pixel in the preview. */
const PREVIEW_SCALE = 4;

/** Centers the checked tile of every style carousel in view (only where the DOM can query). */
function centerCheckedStyles(groups: HTMLElement): void {
  if (typeof groups.querySelectorAll !== 'function') return;
  for (const list of groups.querySelectorAll<HTMLElement>('.ui-char__opts--style')) {
    const checked = list.querySelector<HTMLElement>('[aria-checked="true"]');
    if (checked) list.scrollLeft = checked.offsetLeft - (list.clientWidth - checked.offsetWidth) / 2;
  }
}

/** Draws the character on the preview canvas, scaled up without smoothing. */
function drawPreview(preview: HTMLCanvasElement, appearance: Appearance): void {
  try {
    const sprite = characterSprite({ appearance, dir: 'down', pose: 'stand', frame: 0 });
    preview.width = sprite.canvas.width * PREVIEW_SCALE;
    preview.height = sprite.canvas.height * PREVIEW_SCALE;
    const context = preview.getContext('2d');
    if (!context) return;
    context.imageSmoothingEnabled = false;
    context.clearRect(0, 0, preview.width, preview.height);
    context.drawImage(sprite.canvas, 0, 0, preview.width, preview.height);
  } catch (err) {
    // The art may still be under construction: the editor stays usable without the preview.
    console.warn('[ui] failed to draw the character preview', err);
  }
}

/** The part pickers: a full-body preview plus groups of choices (skin to accessory) that redraw on every pick. */
export class AppearanceFields {
  /** Full-body preview (canvas). */
  readonly preview: HTMLCanvasElement;
  /** Groups of parts (skin, hair...), redrawn on every choice. */
  readonly groups: HTMLElement;
  private draft: Appearance | null = null;

  constructor(private readonly onChange: (appearance: Appearance) => void = () => {}) {
    this.preview = h('canvas', { class: 'ui-char__preview', role: 'img', attrs: { 'aria-label': tr('Prévia do personagem') } });
    this.groups = h('div', { class: 'ui-char__groups' });
  }

  /** Appearance being edited (null before the first `set`). */
  get value(): Appearance | null {
    return this.draft;
  }

  /** Replaces the whole appearance (start of the edit, "Sortear") and redraws. */
  set(appearance: Appearance): void {
    this.draft = appearance;
    this.paint();
  }

  /** Redraws the preview and the options; `focusKey` gives the focus back to the checked option of that row. */
  paint(focusKey?: PartKey): void {
    const appearance = this.draft;
    if (!appearance) return;
    drawPreview(this.preview, appearance);
    this.groups.replaceChildren(...this.groupNodes(appearance));
    centerCheckedStyles(this.groups);
    if (focusKey) this.groups.querySelector<HTMLElement>(`[data-key="${focusKey}"] [aria-checked="true"]`)?.focus();
  }

  /** The fieldsets of every group, with a divider only where the context changes (face and body, clothes, accessory). */
  private groupNodes(appearance: Appearance): HTMLElement[] {
    const options = editorOptions(appearance);
    const nodes: HTMLElement[] = [];
    let section = '';
    for (const group of EDITOR_GROUPS) {
      if (section && group.section !== section) nodes.push(h('hr', { class: 'ui-char__divider' }));
      section = group.section;
      const rows = group.rows
        .filter((row) => rowVisible(row, appearance))
        .map((row) =>
          createEditorRow({ group: group.title, row, appearance, values: options[row.key], onPick: (key, value) => this.pick(key, value) }),
        );
      nodes.push(h('fieldset', { class: 'ui-char__group' }, h('legend', { text: group.title }), ...rows));
    }
    return nodes;
  }

  private pick(key: PartKey, value: string): void {
    if (!this.draft) return;
    this.draft = fitToOptions({ ...this.draft, [key]: value });
    this.paint(key);
    this.onChange(this.draft);
  }
}
