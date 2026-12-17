import type { CharacterFrameRequest, Sprite } from '../../../art/api.type';
import type { Character } from '../../sim/character.module';
import { STORM_LIFT } from '../../sim/shell.module';
import type { Particles } from '../particles.component';
import { shadowSprite } from '../props/props.component';
import { opaqueBounds } from '../scene/scene.component';
import { seasonalCostume } from '../seasonal/seasonal.component';
import { blankFrameRequest, tryCharacterFrame } from './character-frame.util';
import type { FrameState } from './frame.type';
import { drawGroundRings } from './ground-rings.module';
import { headOf, type HeadInfo } from './head-registry.module';
import { headIconOf, iconBounce, isWaitingForShell, type HeadIcon } from './head-icon.module';
import type { IconQueue } from './icon-queue.module';
import type { WorldServices } from './world-services.type';

/**
 * Mouth of the popcorn bucket (px, relative to the feet) in the seated 'wait' pose, by direction: it follows the art's rig,
 * hugged to the chest from the front, beside the hip from behind, on the lap from the side.
 */
const POPCORN_DX: Readonly<Record<string, number>> = { down: 0, up: -9, left: -5, right: 5 };
const POPCORN_DY: Readonly<Record<string, number>> = { down: 11, up: 8, left: 9, right: 9 };
/** Where the head sits when there is no sprite: a plain box of this size above the feet. */
const FALLBACK_BODY = { width: 14, height: 26 } as const;
/** How often rain drops fall from the storm cloud (per second) and how wide the cloud is. */
const RAIN_RATE_PER_SECOND = 24;
const RAIN_SPREAD = 7;
/** Popcorn jumps again after this long (ms): a fixed part and a random one. */
const POPCORN_GAP = { min: 450, spread: 1200 } as const;
/** Chance of a second kernel jumping with the first one. */
const POPCORN_DOUBLE_CHANCE = 0.3;

/** The feet position of a character on the screen. */
interface Feet {
  x: number;
  y: number;
}

/** Draws characters: rings and shadow under the feet, the sprite, its head record and the icons that go above the head. */
export class CharacterPainter {
  private readonly request: CharacterFrameRequest = blankFrameRequest();

  constructor(
    private readonly services: WorldServices,
    private readonly parts: { heads: Map<string, HeadInfo>; icons: IconQueue; particles: Particles },
  ) {}

  /** Draws one character and records where its head is. */
  draw(person: Character, frame: FrameState): void {
    const { ctx } = frame;
    const head = headOf(this.parts.heads, person);
    // the lateral lane of whoever walks (two on the same path do not become one two-headed doll)
    const feet = { x: Math.round(person.x + person.offX), y: Math.round(person.y + person.offY) };
    if (person.pose === 'walk' || person.pose === 'run') frame.motion = true;
    ctx.globalAlpha = person.alpha;
    this.drawUnderFeet(person, feet, frame);
    const sprite = this.pickSprite(person, frame);
    this.drawBody(head, { sprite, feet, ctx });
    ctx.globalAlpha = 1;
    head.x = feet.x;
    head.feetY = feet.y;
    head.visible = true;
    head.depth = person.depth();
    this.queueHeadExtras(person, { head, feet, hasSprite: sprite !== null }, frame);
  }

  /** Rings on the floor (alert, selection, hover) and the shadow of whoever is standing. */
  private drawUnderFeet(person: Character, feet: Feet, frame: FrameState): void {
    const { selection } = frame;
    drawGroundRings(frame.ctx, {
      x: feet.x,
      y: feet.y,
      now: frame.now,
      alerting: person.mode === 'wait',
      selected: selection.agent === person.id,
      hovered: selection.hover === person.id,
    });
    if (person.seated) return;
    const shadow = shadowSprite();
    frame.ctx.drawImage(shadow.canvas, feet.x - shadow.ax, feet.y - shadow.ay);
  }

  /** The sprite of the person; a pose the art does not have yet falls back to sitting still. */
  private pickSprite(person: Character, frame: FrameState): Sprite | null {
    const { art } = this.services;
    const request = this.request;
    request.appearance = person.appearance;
    request.dir = person.dir;
    request.pose = person.pose;
    request.held = person.held;
    request.seated = person.seated;
    request.costume = seasonalCostume(frame.theme, person.info.seed);
    const sprite = tryCharacterFrame(art, request, person.animT);
    if (sprite || (request.pose !== 'wait' && request.held !== 'popcorn')) return sprite;
    // art still without the wait/popcorn pose: sitting still
    request.pose = request.pose === 'wait' ? 'sit' : request.pose;
    request.held = 'none';
    return tryCharacterFrame(art, request, person.animT);
  }

  /** Draws the sprite (or nothing, without art) and fills in the bounding box of the head record. */
  private drawBody(head: HeadInfo, body: { sprite: Sprite | null; feet: Feet; ctx: CanvasRenderingContext2D }): void {
    const { sprite, feet, ctx } = body;
    if (!sprite) {
      head.bx = feet.x - FALLBACK_BODY.width / 2;
      head.by = feet.y - FALLBACK_BODY.height;
      head.bw = FALLBACK_BODY.width;
      head.bh = FALLBACK_BODY.height;
      head.y = feet.y - FALLBACK_BODY.height;
      return;
    }
    const left = feet.x - sprite.ax;
    const top = feet.y - sprite.ay;
    ctx.drawImage(sprite.canvas, left, top);
    const bounds = opaqueBounds(sprite.canvas);
    head.bx = left + bounds.x;
    head.by = top + bounds.y;
    head.bw = bounds.w;
    head.bh = bounds.h;
    head.y = top + bounds.y;
  }

  /** The icon above the head (drawn after the light), the rain of a storm, the nap "zzz" and the popcorn jumping from the bucket. */
  private queueHeadExtras(person: Character, spot: { head: HeadInfo; feet: Feet; hasSprite: boolean }, frame: FrameState): void {
    const { head, feet } = spot;
    const { now } = frame;
    const icon = headIconOf(person, now);
    if (icon) this.queueIcon(person, { head, feet, icon }, frame);
    const waiting = isWaitingForShell(person);
    if (waiting && person.shellStage === 'nap' && person.pose === 'sleep') {
      // napping: "zzz" floating above and to the right of the hourglass (the "xN" seal stays below)
      this.parts.icons.push({
        x: feet.x + 10,
        y: head.y - 13,
        name: 'zzz',
        bounce: Math.round(Math.sin(now / 500) * 1.5),
        alpha: person.alpha,
        badge: 0,
      });
    }
    if (waiting && spot.hasSprite && person.pose === 'wait' && person.held === 'popcorn' && now >= person.popcornAt)
      this.popcorn(person, feet, now);
  }

  /** Queues the head icon; a storm cloud also rains down on the head. */
  private queueIcon(person: Character, spot: { head: HeadInfo; feet: Feet; icon: HeadIcon }, frame: FrameState): void {
    const { head, feet, icon } = spot;
    const { name } = icon;
    const bounce = iconBounce({ name, person, now: frame.now });
    const lift = name === 'storm' ? STORM_LIFT : 0;
    this.parts.icons.push({ x: feet.x, y: head.y - 2 - lift, name, bounce, alpha: person.alpha, badge: icon.badge });
    // rain: drops fall from the cloud to the head
    if (name === 'storm' && Math.random() < frame.dt * RAIN_RATE_PER_SECOND) {
      this.parts.particles.rain(feet.x - 3 + Math.floor(Math.random() * RAIN_SPREAD), head.y - 3 - lift, lift + 1);
    }
  }

  /** A kernel (sometimes two) jumps out of the bucket now and then. */
  private popcorn(person: Character, feet: Feet, now: number): void {
    person.popcornAt = now + POPCORN_GAP.min + Math.random() * POPCORN_GAP.spread;
    const x = feet.x - 1 + (POPCORN_DX[person.dir] ?? 0);
    const y = feet.y - 1 - (POPCORN_DY[person.dir] ?? 10);
    this.parts.particles.popcorn(x, y);
    if (Math.random() < POPCORN_DOUBLE_CHANCE) this.parts.particles.popcorn(x, y);
  }
}
