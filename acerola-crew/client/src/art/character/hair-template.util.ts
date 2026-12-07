import type { Tpl } from './hair-template.type';

/** Builds a template placed at column offset `x` and first row `y`. */
export function tpl(x: number, y: number, rows: readonly string[]): Tpl {
  return { x, y, rows };
}
