/** What an entity in the depth-sorted list is. The numbers break ties between equal depths (lower first). */
export const EntityKind = {
  /** A furniture piece (its sprite); the whole piece when the room is building or dismantling. */
  FurnBase: 0,
  /** Only the animated parts of a furniture piece (screen, steam): its sprite is already in the layer. */
  FurnAnim: 1,
  /** The front part of a furniture piece (chair back, stall door): drawn over whoever is inside. */
  FurnFront: 2,
  Char: 3,
  Prop: 4,
  Car: 5,
} as const;

/** One of the `EntityKind` values. */
export type EntityKind = (typeof EntityKind)[keyof typeof EntityKind];
