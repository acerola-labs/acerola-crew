// Draws from a seeded rng that the social scripts share. The ORDER in which an rng is consumed defines the outcome, so every
// helper here draws exactly once (or says otherwise).

/** A random number between `min` and `max` (one draw). */
export function between(rng: () => number, min: number, max: number): number {
  return min + rng() * (max - min);
}

/** A random item of the list, or undefined when it is empty (one draw when it is not). */
export function randomOf<T>(list: readonly T[], rng: () => number): T | undefined {
  return list.length ? list[Math.floor(rng() * list.length) % list.length] : undefined;
}
