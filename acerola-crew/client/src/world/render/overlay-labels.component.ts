// Name labels of the characters: the account chip, the name and the SUB / CODEX / visitor badges.
import type { Character } from '../sim/character.module';
import { circlePath, steppedRect } from './overlay-shapes.util';
import { BADGE_FONT, CHIP_FONT, CODEX_CHIP_BG, LABEL_FONT, LABEL_H } from './overlay-style.data';
import { iconLift, luminance, toolBadge, visitorBadge } from './overlay-text.util';
import type { Label, OverlayEnv, Selection } from './overlay-types.type';
import type { HeadInfo } from './renderer.component';

/** Widths (px) of the parts of a label. */
interface LabelWidths {
  nameW: number;
  chipW: number;
  badgeW: number;
  codexW: number;
}

/** The account of a character, as the labels need it. */
interface LabelAccount {
  short: string;
  color: string;
}

/** Width of the account chip plus its gap. */
const CHIP_WIDTH = 13;
/** Horizontal padding of the badges (both sides). */
const BADGE_PAD = 7;
/** Default color of the lanyard badge. */
const LANYARD_FALLBACK = '#f2b33d';
/** Corner radius of the label. */
const LABEL_RADIUS = 7.5;

/** Creates, places and paints the labels; the objects are reused between frames. */
export class LabelLayer {
  private readonly pool: Label[] = [];
  private used = 0;

  constructor(private readonly env: OverlayEnv) {}

  /** Starts a frame: every pooled label is free again. */
  reset(): void {
    this.used = 0;
  }

  /** A pooled label filled with the given character data. */
  take(character: Character, head: HeadInfo, request: { prio: number; above: boolean; compact: boolean }): Label {
    let label = this.pool[this.used];
    if (!label) {
      label = { type: 'label', ch: character, head, prio: request.prio, above: request.above, compact: false, x: 0, y: 0, w: 0, h: 0 };
      this.pool[this.used] = label;
    } else {
      label.ch = character;
      label.head = head;
      label.prio = request.prio;
      label.above = request.above;
    }
    label.compact = request.compact;
    this.used++;
    return label;
  }

  /** Widths of the parts. The tool badge ("CODEX"), like "SUB", only shows outside the compact mode. */
  private widths(label: Label): LabelWidths {
    const { sim, text } = this.env;
    const character = label.ch;
    const nameW = text.measure(LABEL_FONT, character.info.name);
    const chipW = sim.accounts.get(character.info.account) ? CHIP_WIDTH : 0;
    const visitor = character === sim.visitor;
    const subShown = character.info.kind === 'sub' && !label.compact;
    const badgeW = visitor
      ? text.measure(BADGE_FONT, visitorBadge()) + BADGE_PAD
      : subShown
        ? text.measure(BADGE_FONT, 'SUB') + BADGE_PAD
        : 0;
    const tool = label.compact ? undefined : toolBadge(character.info.provider);
    const codexW = tool ? text.measure(BADGE_FONT, tool) + BADGE_PAD : 0;
    return { nameW, chipW, badgeW, codexW };
  }

  /** Places the label at the feet (or above the head); on collision tries the other side. */
  place(label: Label): boolean {
    const { sim, space, slots } = this.env;
    const { nameW, chipW, badgeW, codexW } = this.widths(label);
    const w = Math.round(nameW + 10 + chipW + (badgeW ? badgeW + 3 : 0) + (codexW ? codexW + 3 : 0));
    const h = LABEL_H;
    const x = Math.round(space.toScreenX(label.head.x) - w / 2);
    const below = Math.round(space.toScreenY(label.head.feetY) + 3);
    const lift = iconLift(sim, label.ch) * space.zoom;
    const over = Math.round(space.toScreenY(label.head.y) - lift - h - 3);
    const first = label.above ? over : below;
    const second = label.above ? below : over;
    label.w = w;
    label.h = h;
    label.x = x;
    if (!slots.overlaps(x, first, w, h)) label.y = first;
    else if (!slots.overlaps(x, second, w, h)) label.y = second;
    else if (label.prio >= 90) label.y = first;
    else return false;
    slots.place(label.x, label.y, w, h);
    return true;
  }

  /** Paints one label. */
  draw(label: Label, selection: Selection): void {
    const { ctx, sim } = this.env;
    const character = label.ch;
    const account = sim.accounts.get(character.info.account);
    const widths = this.widths(label);
    const { x, y, w, h } = label;
    ctx.fillStyle =
      selection.agent === character.id ? 'rgba(18,96,140,0.95)' : character.mode === 'wait' ? 'rgba(120,78,0,0.92)' : 'rgba(22,26,38,0.82)';
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, LABEL_RADIUS);
    ctx.fill();
    let cx = x + 4;
    if (account) {
      this.paintChip(account, character.info.provider === 'codex' || account.provider === 'codex', { cx, y, h });
      cx += widths.chipW;
    }
    ctx.font = LABEL_FONT;
    ctx.fillStyle = '#f5f7fb';
    ctx.fillText(character.info.name, cx + 1, y + h / 2 + 0.5);
    cx += widths.nameW + 4;
    if (widths.badgeW) {
      this.paintBadge(label, cx, widths.badgeW);
      cx += widths.badgeW + 3;
    } else if (character.info.kind === 'sub') {
      this.paintCompactSubDot(label);
    }
    if (widths.codexW) this.paintToolBadge(label, cx, widths.codexW);
  }

  /** Account chip: hollow stepped chip on Codex (dark fill, border and letter in the account color, like the panels), solid disc otherwise. */
  private paintChip(account: LabelAccount, codex: boolean, anchor: { cx: number; y: number; h: number }): void {
    const { ctx } = this.env;
    const { cx, y, h } = anchor;
    if (codex) {
      steppedRect(ctx, { x: cx, y: y + h / 2 - 5, w: 10, h: 10 }, 2);
      ctx.fillStyle = CODEX_CHIP_BG;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = account.color;
      steppedRect(ctx, { x: cx + 0.75, y: y + h / 2 - 4.25, w: 8.5, h: 8.5 }, 1.6);
      ctx.stroke();
      this.paintChipLetter(account, account.color, anchor);
      return;
    }
    ctx.beginPath();
    circlePath(ctx, { x: cx + 5, y: y + h / 2, r: 5 });
    ctx.fillStyle = account.color;
    ctx.fill();
    this.paintChipLetter(account, luminance(account.color) > 0.62 ? '#1d2330' : '#ffffff', anchor);
  }

  /** The account's first letter, centered in its chip. */
  private paintChipLetter(account: LabelAccount, color: string, anchor: { cx: number; y: number; h: number }): void {
    const { ctx } = this.env;
    ctx.font = CHIP_FONT;
    ctx.textAlign = 'center';
    ctx.fillStyle = color;
    ctx.fillText(account.short.slice(0, 1), anchor.cx + 5, anchor.y + anchor.h / 2 + 0.5);
    ctx.textAlign = 'left';
  }

  /** "SUB" (or visitor) badge in the lanyard color. */
  private paintBadge(label: Label, cx: number, badgeW: number): void {
    const { ctx, sim } = this.env;
    const { y, h } = label;
    ctx.fillStyle = label.ch.appearance.lanyard ?? LANYARD_FALLBACK;
    ctx.beginPath();
    ctx.roundRect(cx, y + 3, badgeW, h - 6, 4);
    ctx.fill();
    ctx.font = BADGE_FONT;
    ctx.fillStyle = '#2a2000';
    ctx.fillText(label.ch === sim.visitor ? visitorBadge() : 'SUB', cx + 3.5, y + h / 2 + 0.5);
  }

  /** Compact SUB mark: a little dot in the lanyard color. */
  private paintCompactSubDot(label: Label): void {
    const { ctx } = this.env;
    ctx.fillStyle = label.ch.appearance.lanyard ?? LANYARD_FALLBACK;
    ctx.beginPath();
    circlePath(ctx, { x: label.x + label.w - 3, y: label.y + 3, r: 2.5 });
    ctx.fill();
  }

  /** The tool badge ("CODEX") on light glass. */
  private paintToolBadge(label: Label, cx: number, codexW: number): void {
    const { ctx } = this.env;
    const { y, h } = label;
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.beginPath();
    ctx.roundRect(cx, y + 3, codexW, h - 6, 3);
    ctx.fill();
    ctx.font = BADGE_FONT;
    ctx.fillStyle = '#e8ecf5';
    ctx.fillText(toolBadge(label.ch.info.provider) ?? '', cx + 3.5, y + h / 2 + 0.5);
  }
}
