// Kinds of pixel-art particle and the physics and colors that go with each one.

/** Kinds of particle. */
export const ParticleKind = { Popcorn: 0, Confetti: 1, Rain: 2, Coin: 3, Sparkle: 4 } as const;
/** One of the particle kinds. */
export type ParticleKind = (typeof ParticleKind)[keyof typeof ParticleKind];

/** Confetti colors (saturated, readable over the light floor and the carpet). */
export const CONFETTI_COLORS: readonly string[] = ['#ff4d6d', '#ffb11f', '#ffe14d', '#3ddc84', '#3fa7ff', '#b06bff', '#ff7ad9'];
/** Sparkle colors. */
export const SPARKLE_COLORS: readonly string[] = ['#ffffff', '#fff3a6', '#ffd1f0', '#bfe9ff'];
/** Popcorn kernel body color. */
export const POPCORN_BODY = '#fff6dc';
/** Popcorn kernel shade color. */
export const POPCORN_SHADE = '#f2c75c';
/** Raindrop color. */
export const RAIN_COLOR = '#7cc4ff';
/** Coin body color. */
export const COIN_BODY = '#ffcf3a';
/** Coin edge color. */
export const COIN_EDGE = '#c98a12';
/** Coin shine color. */
export const COIN_SHINE = '#fff6c2';

/** Gravity per kind (px/s^2). */
export const GRAVITY: Readonly<Record<ParticleKind, number>> = {
  [ParticleKind.Popcorn]: 260,
  [ParticleKind.Confetti]: 150,
  [ParticleKind.Rain]: 0,
  [ParticleKind.Coin]: 240,
  [ParticleKind.Sparkle]: -14,
};

/** Horizontal drag per kind (fraction lost per second): confetti glides, popcorn does not. */
export const DRAG: Readonly<Record<ParticleKind, number>> = {
  [ParticleKind.Popcorn]: 0,
  [ParticleKind.Confetti]: 2.2,
  [ParticleKind.Rain]: 0,
  [ParticleKind.Coin]: 0,
  [ParticleKind.Sparkle]: 3,
};
