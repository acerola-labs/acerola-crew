// Options shared by every floor painter.

/** What a floor kind may be customized with. */
export interface FloorOpts {
  /** Seed of the pseudo-random details (speckles, grain, stains). */
  seed: number;
  /** Main color override (carpet base, grass or ground color for a seasonal map). */
  tint?: string;
  /** Secondary color override (carpet alternation). */
  tint2?: string;
}
