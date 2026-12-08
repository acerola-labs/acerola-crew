// How each kind of particle is painted on the world canvas (one small painter per kind).
import {
  COIN_BODY,
  COIN_EDGE,
  COIN_SHINE,
  CONFETTI_COLORS,
  ParticleKind,
  POPCORN_BODY,
  POPCORN_SHADE,
  RAIN_COLOR,
  SPARKLE_COLORS,
} from './particle-kind.data';

/** Everything a painter needs to draw one particle. */
export interface ParticlePaint {
  ctx: CanvasRenderingContext2D;
  /** Rounded world position. */
  x: number;
  y: number;
  /** Fraction of the particle's life that is left, 1..0. */
  lifeLeft: number;
  /** Time in ms (drives the spin and the twinkle). */
  now: number;
  /** The particle's own phase, so neighbors do not spin in lockstep. */
  phase: number;
  /** Index into the kind's color list. */
  colorIndex: number;
}

/** Paints one particle. */
type ParticlePainter = (paint: ParticlePaint) => void;

/** Popcorn: a 2x2 kernel with a shaded corner. */
function paintPopcorn({ ctx, x, y }: ParticlePaint): void {
  ctx.globalAlpha = 1;
  ctx.fillStyle = POPCORN_BODY;
  ctx.fillRect(x, y, 2, 2);
  ctx.fillStyle = POPCORN_SHADE;
  ctx.fillRect(x + 1, y + 1, 1, 1);
}

/** Confetti: spins in the air, alternating between 2x1 and 1x2. */
function paintConfetti({ ctx, x, y, lifeLeft, now, phase, colorIndex }: ParticlePaint): void {
  ctx.globalAlpha = Math.min(1, lifeLeft * 3.5);
  ctx.fillStyle = CONFETTI_COLORS[colorIndex % CONFETTI_COLORS.length];
  const flip = Math.sin(now / 90 + phase) > 0;
  ctx.fillRect(x, y, flip ? 2 : 1, flip ? 1 : 2);
}

/** Coin: spins, alternating between the face (3x3 with a shine) and the edge-on view (1x3). */
function paintCoin({ ctx, x, y, now, phase }: ParticlePaint): void {
  ctx.globalAlpha = 1;
  const faceUp = Math.sin(now / 70 + phase) > -0.3;
  if (!faceUp) {
    ctx.fillStyle = COIN_BODY;
    ctx.fillRect(x, y - 1, 1, 3);
    return;
  }
  ctx.fillStyle = COIN_EDGE;
  ctx.fillRect(x - 1, y - 1, 3, 3);
  ctx.fillStyle = COIN_BODY;
  ctx.fillRect(x - 1, y - 1, 2, 2);
  ctx.fillStyle = COIN_SHINE;
  ctx.fillRect(x - 1, y - 1, 1, 1);
}

/** Sparkle: a twinkling 4-point star (3x3 cross or a dot). */
function paintSparkle({ ctx, x, y, lifeLeft, now, phase, colorIndex }: ParticlePaint): void {
  ctx.globalAlpha = Math.min(1, lifeLeft * 2.5);
  ctx.fillStyle = SPARKLE_COLORS[colorIndex % SPARKLE_COLORS.length];
  if (Math.sin(now / 90 + phase) <= 0) {
    ctx.fillRect(x, y, 1, 1);
    return;
  }
  ctx.fillRect(x - 1, y, 3, 1);
  ctx.fillRect(x, y - 1, 1, 3);
}

/** Raindrop: a 1x2 streak. */
function paintRain({ ctx, x, y }: ParticlePaint): void {
  ctx.globalAlpha = 0.9;
  ctx.fillStyle = RAIN_COLOR;
  ctx.fillRect(x, y, 1, 2);
}

/** Painter of each particle kind. */
export const PARTICLE_PAINTERS: Readonly<Record<ParticleKind, ParticlePainter>> = {
  [ParticleKind.Popcorn]: paintPopcorn,
  [ParticleKind.Confetti]: paintConfetti,
  [ParticleKind.Coin]: paintCoin,
  [ParticleKind.Sparkle]: paintSparkle,
  [ParticleKind.Rain]: paintRain,
};
