// State of a character: position, pose, animation, step queue and visual markers.
import type { AgentInfo } from '../../../../shared/types.type';
import type { Appearance, Dir, HeldItem, IconName, Pose } from '../../art/api.type';
import { mulberry32 } from '../../../../shared/hash.util';
import { FOOT_DX, FOOT_DY, TILE } from '../constants.data';
import type { Mode } from './behavior.module';
import type { Gathering } from '../social/gathering/gathering.module';
import type { ShellStage } from './shell.module';
import type { Step } from './steps.type';

/** XOR salts that derive the behavior rng and the cosmetic rng from the agent seed. */
const BEHAVIOR_SEED_SALT = 0x9e3779b9;
const COSMETIC_SEED_SALT = 0x51ed27a3;
/** Walking pace varies between 0.92x and 1.08x. */
const PACE_MIN = 0.92;
const PACE_SPAN = 0.16;
/** Maximum lane offset in px (lane is rounded to an integer in [-3, 3]). */
const LANE_MAX_PX = 3.5;
/** Lane share used on the vertical axis when walking sideways. */
const VERTICAL_LANE_SHARE = 0.6;
/** How fast the visual offset eases toward its target (per second). */
const LANE_EASE_RATE = 5;
/** Offsets smaller than this (px) snap to zero. */
const LANE_SNAP_PX = 0.05;
/** Movement smaller than this (px) has no dominant direction. */
const DIRECTION_EPSILON = 0.01;

/** One agent's character in the office: position, pose, behavior state, step queue and markers. */
export class Character {
  readonly id: string;
  info: AgentInfo;
  appearance: Appearance;
  readonly rng: () => number;

  // position (world px; feet) and logical tile (always walkable when standing still)
  x = 0;
  y = 0;
  tx = 0;
  ty = 0;
  dir: Dir = 'down';
  pose: Pose = 'stand';
  held: HeldItem = 'none';
  seated = false;
  alpha = 1;
  visible = true;
  /** Forced depth (seats). null = uses y. */
  sortY: number | null = null;
  /** Time (ms) in the current pose, to pick the animation frame. */
  animT = 0;

  // behavior
  mode: Mode = 'idle';
  queue: Step[] = [];
  step: Step | null = null;
  stepT = 0;
  stepStarted = false;
  /** Replan as soon as the current (non-interruptible) step ends. */
  replan = false;
  /** Spot of the desk/stool/work point (reserved while the character exists). */
  homeSpot: string | null = null;
  /** Spot where the character is now (seat/machine), besides home. */
  atSpot: string | null = null;
  /** Temporary spots reserved during an outing. */
  tempSpots: string[] = [];
  roomId: string;
  leaving = false;
  gone = false;
  arriving = false;
  missingSince: number | null = null;
  /** Next outing of the idle character (epoch ms). */
  nextOutingAt = 0;
  /** Gathering the character takes part in (or is heading to). */
  gathering: Gathering | null = null;
  /** While waiting on a shell: next attempt to join a gathering (epoch ms; 0 = schedule one). */
  nextSocialAt = 0;
  /** Draw only after this instant (elevator queue). */
  hiddenUntil = 0;
  /** Hidden (inside a stall or a closed elevator). */
  inside = false;
  /** Next time the planner may run (avoids replanning every frame needlessly). */
  thinkAt = 0;
  /** Subagent has already delivered the result to its parent. */
  delivered = false;
  /** End of the stall use (epoch ms). */
  stallUntil = 0;
  /** Origin of a seat entry/exit (short interpolation). */
  enterFrom: { x: number; y: number } | null = null;
  /** Crowded room: tile where the character works standing (no reserved spot). */
  standTile: { x: number; y: number } | null = null;
  /** Own walking pace (+-8%), so those leaving together do not walk in a perfect line. */
  readonly speedK: number;
  /** Side lane (px) when walking: two characters on the same path do not overlap. */
  readonly lane: number;
  /** Current visual offset (px), eased toward the lane while walking. */
  offX = 0;
  offY = 0;

  // markers
  icon: IconName | null = null;
  iconUntil = 0;
  iconAt = 0;
  bubbleText: string | null = null;
  bubbleIcon = '';
  bubbleAt = 0;
  bubbleUntil = 0;
  /** Mini chat bubble (emoji). */
  chatEmoji = '';
  chatUntil = 0;
  /** Short speech (little text bubble) from gatherings: invitations, chat, cheering, bets. */
  sayText = '';
  sayAt = 0;
  sayUntil = 0;
  lastActivityId: string | null = null;
  activityChangedAt = 0;

  // shell wait ('shell' mode; rules in sim/shell.module.ts)
  /** Start (epoch ms) of the current wait: the oldest shell. 0 = not waiting. */
  shellSince = 0;
  /** How many shells it waits on (the "xN" of the hourglass). */
  shellCount = 0;
  shellLabel = '';
  /** Stage of the gag (recomputed every frame from the wait age). */
  shellStage: ShellStage | null = null;
  /** When it entered 'shell' mode (world clock): pace of the bubble in 'important' mode. */
  shellEnteredAt = 0;
  /** Cached bubble text: rebuilt only when the displayed time changes (no new string per frame). */
  shellText = '';
  shellTextKey = -1;
  /**
   * Reaction to a shell ending (celebration/lament) in progress until this instant: a mode change
   * does not interrupt it (the queue ends back at the desk and the planner follows the current status).
   */
  reactUntil = 0;
  /** `at` of the last 'ShellDone' Activity already handled (those before arrival do not celebrate). */
  shellDoneAt = 0;
  /** Render: next popcorn that pops out of the bucket (epoch ms). */
  popcornAt = 0;

  constructor(info: AgentInfo, appearance: Appearance) {
    this.id = info.id;
    this.info = info;
    this.appearance = appearance;
    this.roomId = info.roomId;
    this.rng = mulberry32((info.seed ^ BEHAVIOR_SEED_SALT) >>> 0);
    // derived from another generator so the behavior's draw sequence is not altered
    const cosmetic = mulberry32((info.seed ^ COSMETIC_SEED_SALT) >>> 0);
    this.speedK = PACE_MIN + cosmetic() * PACE_SPAN;
    this.lane = Math.round((cosmetic() * 2 - 1) * LANE_MAX_PX);
  }

  /** Eases the visual offset toward the lane (walking) or the center (standing). */
  updateLane(deltaSeconds: number): void {
    const walking = this.pose === 'walk' || this.pose === 'run';
    const horiz = this.dir === 'left' || this.dir === 'right';
    const targetX = walking && !horiz ? this.lane : 0;
    const targetY = walking && horiz ? this.lane * VERTICAL_LANE_SHARE : 0;
    const ease = Math.min(1, deltaSeconds * LANE_EASE_RATE);
    this.offX += (targetX - this.offX) * ease;
    this.offY += (targetY - this.offY) * ease;
    if (Math.abs(this.offX) < LANE_SNAP_PX) this.offX = 0;
    if (Math.abs(this.offY) < LANE_SNAP_PX) this.offY = 0;
  }

  /** Places the feet at the standard point of a tile. */
  placeAtTile(tileX: number, tileY: number): void {
    this.tx = tileX;
    this.ty = tileY;
    this.x = tileX * TILE + FOOT_DX;
    this.y = tileY * TILE + FOOT_DY;
  }

  /** Changes the pose (restarting the animation when it differs) and what is held. */
  setPose(pose: Pose, held: HeldItem = 'none'): void {
    if (this.pose !== pose) {
      this.pose = pose;
      this.animT = 0;
    }
    this.held = held;
  }

  /** Shows (or clears, with null) an icon above the head for `durationMs`. */
  setIcon(icon: IconName | null, durationMs: number, now: number): void {
    this.icon = icon;
    this.iconAt = now;
    this.iconUntil = icon ? now + durationMs : 0;
  }

  /** Shows a text bubble with an icon for `durationMs`. */
  showBubble(icon: string, text: string, durationMs: number, now: number): void {
    this.bubbleIcon = icon;
    this.bubbleText = text;
    this.bubbleAt = now;
    this.bubbleUntil = now + durationMs;
  }

  /** Depth used to sort drawing: the forced one or the y of the feet. */
  depth(): number {
    return this.sortY ?? this.y;
  }
}

/** Dominant direction of a displacement. */
export function dirOf(dx: number, dy: number, fallback: Dir): Dir {
  if (Math.abs(dx) < DIRECTION_EPSILON && Math.abs(dy) < DIRECTION_EPSILON) return fallback;
  if (Math.abs(dx) >= Math.abs(dy)) return dx > 0 ? 'right' : 'left';
  return dy > 0 ? 'down' : 'up';
}

/** Direction of a point looking toward another. */
export function facing(fromX: number, fromY: number, toX: number, toY: number): Dir {
  return dirOf(toX - fromX, toY - fromY, 'down');
}
