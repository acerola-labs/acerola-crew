// Keyboard navigation of a radio group (the arrow keys move the choice, skipping disabled options). Pure.

/** Direction an arrow key moves the choice: forward (+1) or back (-1). */
type RadioStep = 1 | -1;

const ARROW_STEPS: ReadonlyMap<string, RadioStep> = new Map<string, RadioStep>([
  ['ArrowRight', 1],
  ['ArrowDown', 1],
  ['ArrowLeft', -1],
  ['ArrowUp', -1],
]);

/** Where a radio group is and how it can move. */
export interface RadioMove {
  /** Index of the option the move starts from. */
  from: number;
  step: RadioStep;
  /** Number of options in the group. */
  count: number;
  /** Whether the option at an index cannot be chosen. */
  isDisabled(index: number): boolean;
}

/** The step an arrow key asks for, or null for any other key. */
export function radioStepFor(key: string): RadioStep | null {
  return ARROW_STEPS.get(key) ?? null;
}

/** Index of the next enabled option in the step direction (wrapping around, never the starting one), or null if none. */
export function nextEnabledIndex(move: RadioMove): number | null {
  const { from, step, count } = move;
  for (let distance = 1; distance < count; distance++) {
    const index = (((from + step * distance) % count) + count) % count;
    if (!move.isDisabled(index)) return index;
  }
  return null;
}
