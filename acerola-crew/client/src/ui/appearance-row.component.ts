// One row of the appearance editor: a radio group of color swatches or of style tiles (a carousel with scroll arrows).
import type { PartKey } from '../../../shared/appearance/appearance.module';
import { characterSprite, editorConflict, fitToOptions } from '../art/art.module';
import type { Appearance } from '../art/api.type';
import { styleLabel, type EditorRow } from './character/model.module';
import { h, iconButton } from './dom.component';
import { ICONS } from './icons/icons.module';
import { nextEnabledIndex, radioStepFor } from './radio-nav.util';
import { tr } from '../../../shared/i18n.module';

/** Screen pixels per character pixel in a style thumbnail. */
const THUMB_SCALE = 3;
/** Side, in character pixels, of the 20x20 crop that is each style thumbnail (the head by default). */
const THUMB_SIZE = 20;
/** Left edge of the thumbnail crop in the character sprite. */
const THUMB_LEFT = 2;
/** Where the crop starts for the parts that are not on the head (the top and the bottom clothes go down). */
const THUMB_TOP: Partial<Record<PartKey, number>> = { topStyle: 8, bottomStyle: 14 };
/** Share of the carousel width that one arrow click scrolls. */
const CAROUSEL_STEP = 0.8;

/** What a row needs to be built and to report a choice. */
export interface EditorRowRequest {
  /** Title of the group the row belongs to (part of the radio group label). */
  group: string;
  row: EditorRow;
  /** The appearance being edited. */
  appearance: Appearance;
  /** The options of the row, in display order. */
  values: readonly string[];
  /** Called when an option that is not in conflict is chosen. */
  onPick(key: PartKey, value: string): void;
}

/** Drawing of option `value` of `key` on the current character: what the choice changes, not a name. */
function createThumb(key: PartKey, appearance: Appearance, value: string): HTMLCanvasElement {
  const canvas = h('canvas', { class: 'ui-char__thumb', attrs: { 'aria-hidden': 'true' } });
  canvas.width = THUMB_SIZE * THUMB_SCALE;
  canvas.height = THUMB_SIZE * THUMB_SCALE;
  try {
    const sprite = characterSprite({ appearance: fitToOptions({ ...appearance, [key]: value }), dir: 'down', pose: 'stand', frame: 0 });
    const context = canvas.getContext('2d');
    if (!context) return canvas;
    context.imageSmoothingEnabled = false;
    context.drawImage(sprite.canvas, THUMB_LEFT, THUMB_TOP[key] ?? 0, THUMB_SIZE, THUMB_SIZE, 0, 0, canvas.width, canvas.height);
  } catch {
    // The art may still be under construction: the option stays choosable by its name.
  }
  return canvas;
}

/** The button of one option: a swatch for colors, a tile with a thumbnail and a label for styles. */
function createOptionButton(request: EditorRowRequest, value: string): HTMLButtonElement {
  const { row, appearance } = request;
  const isColor = row.kind === 'color';
  const conflict = editorConflict(appearance, row.key, value);
  const label = isColor ? value : styleLabel(row.key, value);
  const checked = value === (appearance[row.key] ?? '');
  return h(
    'button',
    {
      class: isColor ? 'ui-char__swatch' : 'ui-char__tile',
      type: 'button',
      role: 'radio',
      tabIndex: checked ? 0 : -1,
      title: conflict ?? label,
      style: isColor ? `--swatch: ${value}` : undefined,
      attrs: { 'aria-checked': String(checked), 'aria-disabled': conflict ? 'true' : undefined, 'aria-label': isColor ? value : label },
      on: { click: () => (conflict ? undefined : request.onPick(row.key, value)) },
    },
    ...(isColor ? [] : [createThumb(row.key, appearance, value), h('span', { class: 'ui-char__tile-label', text: label })]),
  );
}

/** Arrows change the choice inside the row (radiogroup pattern), skipping disabled options. */
function handleRadioKey(event: KeyboardEvent, buttons: readonly HTMLButtonElement[], request: EditorRowRequest): void {
  const step = radioStepFor(event.key);
  if (!step) return;
  event.preventDefault();
  const from = Math.max(0, buttons.indexOf(document.activeElement as HTMLButtonElement));
  const next = nextEnabledIndex({
    from,
    step,
    count: buttons.length,
    isDisabled: (index) => buttons[index].getAttribute('aria-disabled') === 'true',
  });
  if (next !== null) request.onPick(request.row.key, request.values[next]);
}

/** The radio group of the row; when none is checked (the current value is not an option) the first stays reachable by Tab. */
function createOptionList(request: EditorRowRequest): HTMLElement {
  const { group, row } = request;
  const buttons = request.values.map((value) => createOptionButton(request, value));
  if (buttons.length && !buttons.some((button) => button.tabIndex === 0)) buttons[0].tabIndex = 0;
  const list = h(
    'div',
    {
      class: `ui-char__opts ui-char__opts--${row.kind}`,
      role: 'radiogroup',
      attrs: { 'aria-label': `${group}: ${row.label}`, 'data-key': row.key },
    },
    ...buttons,
  );
  list.addEventListener('keydown', (event) => handleRadioKey(event, buttons, request));
  return list;
}

/** Style options as a carousel of thumbnails, with arrows to walk the row a screenful at a time. */
function createCarousel(list: HTMLElement): HTMLElement {
  const scrollRow = (direction: 1 | -1) => list.scrollBy({ left: direction * list.clientWidth * CAROUSEL_STEP, behavior: 'smooth' });
  const previous = iconButton(ICONS.chevronLeft, tr('Anterior'), () => scrollRow(-1), 'ui-icon-btn--sm ui-char__nav');
  const next = iconButton(ICONS.chevronRight, tr('Próximo'), () => scrollRow(1), 'ui-icon-btn--sm ui-char__nav');
  return h('div', { class: 'ui-char__carousel' }, previous, list, next);
}

/** Builds the row: its label plus the options (swatches in a plain row, style tiles in a carousel). */
export function createEditorRow(request: EditorRowRequest): HTMLElement {
  const label = h('span', { class: 'ui-char__row-label', text: request.row.label });
  const list = createOptionList(request);
  if (request.row.kind === 'color') return h('div', { class: 'ui-char__row' }, label, list);
  return h('div', { class: 'ui-char__row ui-char__row--carousel' }, label, createCarousel(list));
}
