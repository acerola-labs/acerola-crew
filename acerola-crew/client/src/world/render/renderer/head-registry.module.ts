import type { Character } from '../../sim/character.module';

/** Position of each character's head (world px) as of the last frame it was drawn. */
export interface HeadInfo {
  x: number;
  y: number;
  feetY: number;
  visible: boolean;
  /** Sprite rectangle (world px) for hit-testing. */
  bx: number;
  by: number;
  bw: number;
  bh: number;
  depth: number;
}

/** The head of a character, created on first use (so the map keeps the order in which people first showed up). */
export function headOf(heads: Map<string, HeadInfo>, character: Character): HeadInfo {
  let head = heads.get(character.id);
  if (!head) heads.set(character.id, (head = { x: 0, y: 0, feetY: 0, visible: false, bx: 0, by: 0, bw: 0, bh: 0, depth: 0 }));
  return head;
}
