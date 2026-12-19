// Pure motion helpers of the GitHub effects: the reduced-motion switch, the fade of an effect and the beacon rotation.
import type { RoomFx } from '../../../sim/github.module';

/** Duration of the fade-in of an effect, in ms. */
const FADE_IN_MS = 300;
/** Duration of the fade-out of an effect, in ms. */
const FADE_OUT_MS = 600;
/** How many drawn frames one full turn of the beacon has. */
const BEACON_FRAMES = 4;
/** Offset that centers the front-facing frame on phase 0. */
const FRAME_OFFSET = 0.125;

let reducedMq: MediaQueryList | null | undefined;

/** prefers-reduced-motion (the MediaQueryList follows the change on its own). */
export function reducedMotion(): boolean {
  if (reducedMq === undefined) reducedMq = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  return !!reducedMq?.matches;
}

/** Fade-in (300 ms) and fade-out (600 ms) of an effect: 0..1. */
export function fxFade(effect: Pick<RoomFx, 'start' | 'end'>, now: number): number {
  return Math.max(0, Math.min(1, (now - effect.start) / FADE_IN_MS, (effect.end - now) / FADE_OUT_MS));
}

/** Beacon frame at turn phase `phase` (0 = facing front): front, right, back, left. */
export function beaconFrame(phase: number): number {
  return Math.min(BEACON_FRAMES - 1, Math.floor(((((phase + FRAME_OFFSET) % 1) + 1) % 1) * BEACON_FRAMES));
}

/** How much the lamp faces the viewer at turn phase `phase` (1 = front, 0 = sideways or back). */
export function beaconFacing(phase: number): number {
  return Math.max(0, Math.cos(phase * Math.PI * 2));
}
