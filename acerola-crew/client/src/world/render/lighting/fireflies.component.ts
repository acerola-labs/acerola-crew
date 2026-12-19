// Fireflies blinking over the lawn and the gardens on the deepest nights.
import { mulberry32 } from '../../../../../shared/hash.util';
import type { ExteriorLayout } from '../../layout/exterior.module';
import type { LightScene, View } from './types.type';
import { glowSprite } from '../props/props.component';

/** How many fireflies hover around the garden. */
const FIREFLY_COUNT = 26;
/** A firefly only shows while its blink wave is above this level. */
const BLINK_THRESHOLD = 0.2;
const SEED_BASE = 0xf1e5;

interface Firefly {
  x: number;
  y: number;
  phase: number;
  driftX: number;
  driftY: number;
  blink: number;
}

/** The firefly swarm: positions are fixed by a seed, tied to the exterior layout. */
export class FireflyField {
  private flies: Firefly[] = [];
  private seededFor: ExteriorLayout | null = null;

  /** Draws the fireflies with the strength (0..1) and the time given by `pulse`. */
  draw(ctx: CanvasRenderingContext2D, scene: LightScene, view: View, pulse: { now: number; strength: number }): void {
    if (this.seededFor !== scene.exterior) this.seed(scene.exterior);
    const dot = glowSprite('#d8ff7a', 12);
    const seconds = pulse.now / 1000;
    for (const fly of this.flies) {
      const x = fly.x + Math.sin(seconds * fly.driftX + fly.phase) * 7;
      const y = fly.y + Math.cos(seconds * fly.driftY + fly.phase * 1.7) * 4;
      if (x < view.x0 - 8 || x > view.x1 + 8 || y < view.y0 - 8 || y > view.y1 + 8) continue;
      const wave = Math.sin(seconds * fly.blink + fly.phase * 3);
      if (wave <= BLINK_THRESHOLD) continue;
      const alpha = Math.pow((wave - BLINK_THRESHOLD) / 0.8, 2) * pulse.strength;
      ctx.globalAlpha = 0.9 * alpha;
      ctx.drawImage(dot, Math.round(x - 6), Math.round(y - 6));
      ctx.globalAlpha = alpha;
      ctx.fillStyle = '#f4ffc8';
      ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
    }
  }

  /** Fireflies near bushes, flowers and trees (fixed positions from the seed). */
  private seed(exterior: ExteriorLayout): void {
    this.seededFor = exterior;
    this.flies = [];
    const rng = mulberry32(SEED_BASE + exterior.bounds.w);
    const spots = exterior.props.filter((prop) => prop.kind === 'bush' || prop.kind === 'flowers' || prop.kind === 'tree');
    if (!spots.length) return;
    for (let i = 0; i < FIREFLY_COUNT; i++) {
      const spot = spots[Math.floor(rng() * spots.length)];
      this.flies.push({
        x: spot.x + (rng() - 0.5) * 28,
        y: spot.y - 6 - rng() * 14,
        phase: rng() * Math.PI * 2,
        driftX: 0.25 + rng() * 0.35,
        driftY: 0.3 + rng() * 0.4,
        blink: 0.6 + rng() * 0.9,
      });
    }
  }
}
