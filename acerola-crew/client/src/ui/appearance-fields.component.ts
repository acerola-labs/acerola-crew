// Peças do personagem (pele, cabelo e estilo, olhos, roupa, calça, sapato, acessório, barba) com a prévia de corpo
// inteiro: o miolo do editor de personagem, usado na gaveta do agente (character-editor.ts) e no personagem do Crew
// World (world/settings-world.ts). Quem usa guarda o nome, salva e decide o que mandar; aqui só se escolhe a aparência.
import type { PartKey } from '../../../shared/appearance';
import { characterSprite, editorConflict, editorOptions, fitToOptions } from '../art/art.module';
import type { Appearance } from '../art/api.type';
import { EDITOR_GROUPS, rowVisible, styleLabel, type EditorRow } from './character-model.module';
import { h, iconButton } from './dom.component';
import { ICONS } from './icons.module';
import { tr } from '../../../shared/i18n';

/** Pixels de tela por pixel do personagem na prévia. */
const PREVIEW_SCALE = 4;

/** Miniatura de cada opção de estilo: recorte de 20x20 do personagem (cabeça por padrão; a roupa e a calça descem). */
const THUMB_SCALE = 3;
const THUMB_SIZE = 20;
const THUMB_TOP: Partial<Record<PartKey, number>> = { topStyle: 8, bottomStyle: 14 };

export class AppearanceFields {
  /** Prévia de corpo inteiro (canvas). */
  readonly preview: HTMLCanvasElement;
  /** Grupos de peças (pele, cabelo...), redesenhados a cada escolha. */
  readonly groups: HTMLElement;
  private draft: Appearance | null = null;

  constructor(private readonly onChange: (a: Appearance) => void = () => {}) {
    this.preview = h('canvas', { class: 'ui-char__preview', role: 'img', attrs: { 'aria-label': tr('Prévia do personagem') } });
    this.groups = h('div', { class: 'ui-char__groups' });
  }

  /** Aparência em edição (null antes do primeiro `set`). */
  get value(): Appearance | null {
    return this.draft;
  }

  /** Troca a aparência inteira (começo da edição, "Sortear") e redesenha. */
  set(a: Appearance): void {
    this.draft = a;
    this.paint();
  }

  private pick(key: PartKey, value: string): void {
    if (!this.draft) return;
    this.draft = fitToOptions({ ...this.draft, [key]: value });
    this.paint(key);
    this.onChange(this.draft);
  }

  /** Redesenha a prévia e as opções; `focusKey` devolve o foco à opção marcada daquela linha. */
  paint(focusKey?: PartKey): void {
    const a = this.draft;
    if (!a) return;
    this.drawPreview(a);
    const options = editorOptions(a);
    const nodes: HTMLElement[] = [];
    let section = '';
    for (const g of EDITOR_GROUPS) {
      // Divisória só quando o contexto muda (rosto e corpo, roupas, acessório), não entre todo grupo.
      if (section && g.section !== section) nodes.push(h('hr', { class: 'ui-char__divider' }));
      section = g.section;
      nodes.push(
        h(
          'fieldset',
          { class: 'ui-char__group' },
          h('legend', { text: g.title }),
          ...g.rows.filter((r) => rowVisible(r, a)).map((r) => this.row(g.title, r, a, options[r.key])),
        ),
      );
    }
    this.groups.replaceChildren(...nodes);
    if (typeof this.groups.querySelectorAll === 'function') {
      for (const list of this.groups.querySelectorAll<HTMLElement>('.ui-char__opts--style')) {
        const on = list.querySelector<HTMLElement>('[aria-checked="true"]');
        if (on) list.scrollLeft = on.offsetLeft - (list.clientWidth - on.offsetWidth) / 2;
      }
    }
    if (focusKey) this.groups.querySelector<HTMLElement>(`[data-key="${focusKey}"] [aria-checked="true"]`)?.focus();
  }

  private row(group: string, r: EditorRow, a: Appearance, values: readonly string[]): HTMLElement {
    const current = a[r.key] ?? '';
    const isColor = r.kind === 'color';
    const buttons = values.map((v) => {
      const conflict = editorConflict(a, r.key, v);
      const label = isColor ? v : styleLabel(r.key, v);
      return h(
        'button',
        {
          class: isColor ? 'ui-char__swatch' : 'ui-char__tile',
          type: 'button',
          role: 'radio',
          tabIndex: v === current ? 0 : -1,
          title: conflict ?? label,
          style: isColor ? `--swatch: ${v}` : undefined,
          attrs: { 'aria-checked': String(v === current), 'aria-disabled': conflict ? 'true' : undefined, 'aria-label': isColor ? v : label },
          on: { click: () => (conflict ? undefined : this.pick(r.key, v)) },
        },
        ...(isColor ? [] : [this.thumb(r.key, a, v), h('span', { class: 'ui-char__tile-label', text: label })]),
      );
    });
    if (buttons.length && !buttons.some((b) => b.tabIndex === 0)) buttons[0].tabIndex = 0;
    const list = h(
      'div',
      { class: `ui-char__opts ui-char__opts--${r.kind}`, role: 'radiogroup', attrs: { 'aria-label': `${group}: ${r.label}`, 'data-key': r.key } },
      ...buttons,
    );
    list.addEventListener('keydown', (ev) => this.onRadioKey(ev, buttons, r.key, values));
    const label = h('span', { class: 'ui-char__row-label', text: r.label });
    if (isColor) return h('div', { class: 'ui-char__row' }, label, list);
    // Estilo: carrossel de miniaturas, com setas para andar de uma vez pela fileira.
    const go = (dir: 1 | -1) => list.scrollBy({ left: dir * list.clientWidth * 0.8, behavior: 'smooth' });
    const prev = iconButton(ICONS.chevronLeft, tr('Anterior'), () => go(-1), 'ui-icon-btn--sm ui-char__nav');
    const next = iconButton(ICONS.chevronRight, tr('Próximo'), () => go(1), 'ui-icon-btn--sm ui-char__nav');
    return h('div', { class: 'ui-char__row ui-char__row--carousel' }, label, h('div', { class: 'ui-char__carousel' }, prev, list, next));
  }

  /** Setas mudam a escolha dentro da linha (padrão de radiogroup), pulando opções desabilitadas. */
  private onRadioKey(ev: KeyboardEvent, buttons: HTMLButtonElement[], key: PartKey, values: readonly string[]): void {
    const step = ev.key === 'ArrowRight' || ev.key === 'ArrowDown' ? 1 : ev.key === 'ArrowLeft' || ev.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    ev.preventDefault();
    const n = buttons.length;
    const from = Math.max(0, buttons.indexOf(document.activeElement as HTMLButtonElement));
    for (let i = 1; i < n; i++) {
      const j = (((from + step * i) % n) + n) % n;
      if (buttons[j].getAttribute('aria-disabled') !== 'true') return this.pick(key, values[j]);
    }
  }

  /** Desenho da opção `value` de `key` no personagem atual: o que a escolha muda, não um nome. */
  private thumb(key: PartKey, a: Appearance, value: string): HTMLCanvasElement {
    const c = h('canvas', { class: 'ui-char__thumb', attrs: { 'aria-hidden': 'true' } });
    c.width = THUMB_SIZE * THUMB_SCALE;
    c.height = THUMB_SIZE * THUMB_SCALE;
    try {
      const s = characterSprite({ appearance: fitToOptions({ ...a, [key]: value }), dir: 'down', pose: 'stand', frame: 0 });
      const g = c.getContext('2d');
      if (!g) return c;
      g.imageSmoothingEnabled = false;
      g.drawImage(s.canvas, 2, THUMB_TOP[key] ?? 0, THUMB_SIZE, THUMB_SIZE, 0, 0, c.width, c.height);
    } catch {
      // A arte ainda pode estar em construção: a opção continua escolhível pelo nome.
    }
    return c;
  }

  private drawPreview(a: Appearance): void {
    try {
      const s = characterSprite({ appearance: a, dir: 'down', pose: 'stand', frame: 0 });
      const c = this.preview;
      c.width = s.canvas.width * PREVIEW_SCALE;
      c.height = s.canvas.height * PREVIEW_SCALE;
      const g = c.getContext('2d');
      if (!g) return;
      g.imageSmoothingEnabled = false;
      g.clearRect(0, 0, c.width, c.height);
      g.drawImage(s.canvas, 0, 0, c.width, c.height);
    } catch (err) {
      // A arte ainda pode estar em construção: o editor continua utilizável sem a prévia.
      console.warn('[ui] falha ao desenhar a prévia do personagem', err);
    }
  }
}
