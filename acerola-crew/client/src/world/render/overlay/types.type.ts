// Shapes shared by the overlay modules: the floating items and the environment they draw in.
import type { Camera } from '../../camera/camera.module';
import type { Character } from '../../sim/character.module';
import type { Sim } from '../../sim/sim.module';
import type { Placement, ScreenSpace } from './space.module';
import type { TextMeter } from './text-meter.module';
import type { HeadInfo, Renderer } from '../renderer.component';

/** Bubble tone: 'shell' = shell wait (dark terminal bubble, green text); 'say' = speech of the circles (chat, cheering, bets). */
export type Tone = 'info' | 'alert' | 'deliver' | 'shell' | 'say';

/** A speech or activity bubble above a character's head. */
export interface Bubble {
  type: 'bubble';
  ch: Character;
  head: HeadInfo;
  icon: string;
  text: string;
  tone: Tone;
  prio: number;
  alpha: number;
  /** Icon only (no text): overview, collisions and small screens. */
  chip: boolean;
  /** Extra lift (CSS px) when the character's label sits above the head. */
  extraLift: number;
  /** Recency order (newest activity first when rationing). */
  changedAt: number;
  /** Resolved while placing: screen box. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Text already cut to the width. */
  fitted: string;
  /** Went one step up to dodge: the tail reaches down to the head. */
  lifted: boolean;
}

/** The name label of a character. */
export interface Label {
  type: 'label';
  ch: Character;
  head: HeadInfo;
  prio: number;
  /** Label above the head (whoever sits facing the camera behind a desk). */
  above: boolean;
  compact: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Anything floating that competes for screen space. */
export type Item = Bubble | Label;

/** What the user picked: the selected agent and room, and the hovered agent. */
export interface Selection {
  agent: string | null;
  room: string | null;
  hover: string | null;
}

/** Everything the overlay painters share for one frame. */
export interface OverlayEnv {
  readonly ctx: CanvasRenderingContext2D;
  readonly sim: Sim;
  readonly renderer: Renderer;
  readonly camera: Camera;
  readonly text: TextMeter;
  readonly space: ScreenSpace;
  readonly slots: Placement;
}
