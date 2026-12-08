// Screen-space pass (crisp text at device resolution): name labels with the account, activity bubbles, room names, sign
// texts and the selection highlight.
//
// Organization: everything that floats (signs, pills, bubbles, labels) competes for screen space. Items are PLACED in
// decreasing priority (whoever comes later dodges, becomes only the icon or is dropped) and DRAWN in increasing priority
// (the most important stays on top).
import type { WorldOptions } from '../api.module';
import type { Camera } from '../camera.module';
import { COL_W, CORRIDOR_Y, SOUTH_Y } from '../constants.data';
import type { Character } from '../sim/character.module';
import type { Sim } from '../sim/sim.module';
import { resolveBubbleSpec } from './overlay-bubble-specs.module';
import { BubbleLayer } from './overlay-bubbles.component';
import { ExtrasPainter } from './overlay-extras.component';
import { LabelLayer } from './overlay-labels.component';
import { RoomLayer } from './overlay-rooms.component';
import { Placement, ScreenSpace } from './overlay-space.module';
import { LABEL_H, OVERVIEW_PER_ROOM, OVERVIEW_TOTAL, OVERVIEW_ZOOM, TINY_ZOOM } from './overlay-style.data';
import { TextMeter } from './overlay-text-meter.module';
import { rationBubbles, type RationItem } from './overlay-text.util';
import type { Bubble, Item, OverlayEnv, Selection } from './overlay-types.type';
import type { HeadInfo, Renderer } from './renderer.component';

export { ALERT_MAX_W, BUBBLE_MAX_W, OVERVIEW_ZOOM, SAY_MAX_W, SHELL_BUBBLE_ICON, TINY_ZOOM } from './overlay-style.data';
export { headIconLift, rationBubbles, sayIcon, toolBadge, visitorBadge, waitBubbleText } from './overlay-text.util';

/** Above this priority (selected, hovered, alerts) a bubble keeps its text even when rationed. */
const RATION_EXEMPT_PRIO = 75;
/** Zoom from which every named character gets its label (when names are on). */
const NAMES_MIN_ZOOM = 0.99;
/** Zoom below which labels are compact (no badges) unless selected or hovered. */
const COMPACT_LABEL_ZOOM = 2.5;
/** How far (CSS px) beyond the screen a head still counts as visible. */
const HEAD_CULL = { left: 120, right: 120, top: 60, bottom: 80 } as const;

/** What the frame needs while collecting the items of each character. */
interface Frame {
  now: number;
  opts: WorldOptions;
  selection: Selection;
  showAll: boolean;
}

/** Label priority per user state, strongest first. */
function labelPriority(character: Character, flags: { selected: boolean; hovered: boolean; visitor: boolean }): number {
  if (flags.selected) return 100;
  if (flags.hovered) return 95;
  if (flags.visitor) return 92;
  if (character.mode === 'wait') return 90;
  return character.info.kind === 'main' ? 50 : 40;
}

/** Higher priority first; on a tie bubbles before labels, then by the feet (top to bottom). */
function byPriority(first: Item, second: Item): number {
  if (second.prio !== first.prio) return second.prio - first.prio;
  if (first.type === second.type) return first.head.feetY - second.head.feetY;
  return first.type === 'bubble' ? -1 : 1;
}

/** The physical area (column and band) where a character stands now: what clutters the screen. */
function physicalArea(character: Character): string {
  const band = character.ty < CORRIDOR_Y ? 'n' : character.ty < SOUTH_Y ? 'c' : 's';
  return `${Math.floor(character.tx / COL_W)}:${band}`;
}

/** Draws everything that floats over the world in screen space. */
export class Overlay {
  private readonly env: OverlayEnv;
  private readonly rooms: RoomLayer;
  private readonly bubbles: BubbleLayer;
  private readonly labels: LabelLayer;
  private readonly extras: ExtrasPainter;
  private items: Item[] = [];
  private readonly rationIn: RationItem[] = [];
  private readonly rationBubblesOf: Bubble[] = [];

  constructor(
    private readonly ctx: CanvasRenderingContext2D,
    private readonly sim: Sim,
    private readonly renderer: Renderer,
    private readonly camera: Camera,
  ) {
    this.env = { ctx, sim, renderer, camera, text: new TextMeter(ctx), space: new ScreenSpace(), slots: new Placement() };
    this.rooms = new RoomLayer(this.env);
    this.bubbles = new BubbleLayer(this.env);
    this.labels = new LabelLayer(this.env);
    this.extras = new ExtrasPainter(this.env);
  }

  /** Drops the measurements (e.g. after a font has loaded). */
  resetCaches(): void {
    this.env.text.clear();
  }

  /**
   * `outDpr`: density of the canvas the texts are written on. With power saving the world is drawn at 1x (camera.dpr = 1) and
   * scaled up, but names and bubbles stay at the screen density.
   */
  draw(now: number, opts: WorldOptions, selection: Selection, outDpr = this.camera.dpr): void {
    const { ctx, camera, space, slots } = this.env;
    ctx.setTransform(outDpr, 0, 0, outDpr, 0, 0);
    ctx.textBaseline = 'middle';
    slots.clear();
    space.update(camera);
    this.bubbles.reset();
    this.labels.reset();
    this.rooms.drawSelection(selection.room, now);
    // signs and pills first: they are fixed and big; bubbles and labels dodge them
    this.rooms.drawTexts(now);
    this.rooms.drawFxBanners(now);
    this.collectItems({ now, opts, selection, showAll: opts.showNames && space.zoom >= NAMES_MIN_ZOOM });
    this.ration(space.zoom);
    this.placeAndPaint(now, selection);
    this.extras.drawChats(now);
    this.extras.drawFloaters(now);
    ctx.textBaseline = 'alphabetic';
  }

  /** Collects the bubbles and labels of the visible characters. */
  private collectItems(frame: Frame): void {
    const { renderer, space, camera } = this.env;
    this.items.length = 0;
    for (const character of this.sim.people()) {
      const head = renderer.heads.get(character.id);
      if (!head || !head.visible) continue;
      const screenX = space.toScreenX(head.x);
      const screenY = space.toScreenY(head.y);
      if (
        screenX < -HEAD_CULL.left ||
        screenX > camera.viewW + HEAD_CULL.right ||
        screenY < -HEAD_CULL.top ||
        screenY > camera.viewH + HEAD_CULL.bottom
      )
        continue;
      this.collectFor(character, head, frame);
    }
  }

  /** The bubble and the label (when named) of one character. */
  private collectFor(character: Character, head: HeadInfo, frame: Frame): void {
    const { selection } = frame;
    const selected = selection.agent === character.id;
    const hovered = selection.hover === character.id;
    // the visitor (Visit scene) always shows name and badge
    const visitor = character === this.sim.visitor;
    const labeled = selected || hovered || character.mode === 'wait' || frame.showAll || visitor;
    const above = labeled && this.labelAbove(character);
    this.collectBubble({ character, head, frame }, { selected, hovered }, above);
    if (!labeled) return;
    const prio = labelPriority(character, { selected, hovered, visitor });
    const compact = this.env.space.zoom < COMPACT_LABEL_ZOOM && !selected && !hovered;
    this.items.push(this.labels.take(character, head, { prio, above, compact }));
  }

  /** Adds the character's bubble, if it has one now. */
  private collectBubble(
    subject: { character: Character; head: HeadInfo; frame: Frame },
    pointer: { selected: boolean; hovered: boolean },
    above: boolean,
  ): void {
    const { character, head, frame } = subject;
    const spec = resolveBubbleSpec({ ch: character, now: frame.now, mode: frame.opts.bubbles, ...pointer, visit: this.sim.visit });
    if (!spec) return;
    const bubble = this.bubbles.take(character, head, spec);
    bubble.extraLift = above ? LABEL_H + 3 : 0;
    this.items.push(bubble);
  }

  /** Whoever sits facing the camera behind a desk: a label at the feet would cover the colleague's screen. */
  private labelAbove(character: Character): boolean {
    if (!character.seated || character.dir !== 'down' || !character.atSpot) return false;
    const spot = this.sim.spots.get(character.atSpot);
    return !!spot && spot.kind === 'desk';
  }

  /** Places in decreasing priority, then draws in increasing priority (the most important on top). */
  private placeAndPaint(now: number, selection: Selection): void {
    const items = this.items;
    items.sort(byPriority);
    let kept = 0;
    for (const item of items) {
      const placed = item.type === 'bubble' ? this.bubbles.place(item) : this.labels.place(item);
      if (placed) items[kept++] = item;
    }
    items.length = kept;
    for (let i = items.length - 1; i >= 0; i--) {
      const item = items[i];
      if (item.type === 'bubble') this.bubbles.draw(item, now);
      else this.labels.draw(item, selection);
    }
  }

  /** Rationing by zoom: overview with few texts; tiny screens with only critical icons. */
  private ration(zoom: number): void {
    if (zoom < TINY_ZOOM) this.rationTiny();
    else if (zoom < OVERVIEW_ZOOM) this.rationOverview();
  }

  /** Tiny screens: common activity and speech vanish; alerts, deliveries, shell waits and the selected become only the icon. */
  private rationTiny(): void {
    const items = this.items;
    let kept = 0;
    for (const item of items) {
      if (item.type === 'bubble') {
        if ((item.tone === 'info' && item.prio < RATION_EXEMPT_PRIO) || item.tone === 'say') continue;
        item.chip = true;
      }
      items[kept++] = item;
    }
    items.length = kept;
  }

  /** Overview: each physical area keeps the text of its newest bubble; the rest become icons. */
  private rationOverview(): void {
    const candidates = this.rationBubblesOf;
    const inputs = this.rationIn;
    inputs.length = 0;
    candidates.length = 0;
    for (const item of this.items) {
      if (
        item.type !== 'bubble' ||
        (item.tone !== 'info' && item.tone !== 'shell' && item.tone !== 'say') ||
        item.prio >= RATION_EXEMPT_PRIO
      )
        continue;
      inputs.push({ room: physicalArea(item.ch), prio: item.prio, changedAt: item.changedAt });
      candidates.push(item);
    }
    if (!candidates.length) return;
    const keep = rationBubbles(inputs, OVERVIEW_PER_ROOM, OVERVIEW_TOTAL);
    for (let i = 0; i < candidates.length; i++) if (!keep.has(i)) candidates[i].chip = true;
  }
}
