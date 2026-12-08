// Drawing layers of the office: what can be painted once and what must be redrawn every frame.
// Pure (no DOM): tested in furn-layer.util.test.ts.
import type { ExteriorProp } from '../layout/types.type';

/** Rectangle in the world. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Item of the furniture layer: depth (`ay`) and the sprite's rectangle in the world. */
export interface DepthRect extends Rect {
  ay: number;
}

/** Outdoor prop kinds that move relative to passers-by or sit near their path, so they are never pre-painted. */
const DYNAMIC_KINDS: ReadonlySet<ExteriorProp['kind']> = new Set(['lamp', 'bench', 'totem', 'paving']);

/**
 * Outdoor props that never cross anything that moves: they go to the pre-painted layers.
 * Left out: those that appear with a room (`whenRoom`), the lamp post (a car passes in front), the bench, the totem and the
 * paving (near the visitor's path).
 */
export function isStaticProp(prop: Pick<ExteriorProp, 'kind' | 'whenRoom'>): boolean {
  return prop.whenRoom === undefined && !DYNAMIC_KINDS.has(prop.kind);
}

/** Whether two rectangles overlap (touching edges do not count). */
export function overlaps(first: Rect, second: Rect): boolean {
  return first.x < second.x + second.w && first.x + first.w > second.x && first.y < second.y + second.h && first.y + first.h > second.y;
}

/**
 * Furniture of the layer that must be redrawn after something was drawn at `hit` with depth `depth`:
 * those with a greater `ay` that cross `hit` and, in cascade, those with an even greater `ay` that cross any already chosen
 * (otherwise the redraw would cover a piece that is in front of it). `items` comes sorted by `ay`; `out` is reused.
 */
export function redrawSet<T extends DepthRect>(items: readonly T[], hit: Rect, depth: number, out: T[]): T[] {
  out.length = 0;
  for (const item of items) {
    if (item.ay <= depth) continue;
    let pick = overlaps(item, hit);
    for (let i = 0; i < out.length && !pick; i++) pick = overlaps(item, out[i]);
    if (pick) out.push(item);
  }
  return out;
}

/**
 * Props that go to the pre-painted layers: the static ones that touch no dynamic prop. A static prop that crosses the lamp
 * post (or another dynamic one) stays in the depth-sorted list, otherwise the layer would paint it over the post (or under it)
 * even when its `y` says the opposite.
 */
export function layerProps<P extends Pick<ExteriorProp, 'kind' | 'whenRoom'>>(props: readonly P[], rectOf: (prop: P) => Rect): Set<P> {
  const dynamicRects: Rect[] = [];
  for (const prop of props) if (!isStaticProp(prop)) dynamicRects.push(rectOf(prop));
  const layered = new Set<P>();
  for (const prop of props) {
    if (!isStaticProp(prop)) continue;
    const rect = rectOf(prop);
    if (!dynamicRects.some((dynamicRect) => overlaps(dynamicRect, rect))) layered.add(prop);
  }
  return layered;
}
