// Do the usage cards fit on the same row as the other items of the top bar (brand, counters, buttons)?
// Pure (no DOM): tested in ui/usage-row.util.test.ts. The UsageCards (ui/usage.component.ts) measure the DOM and apply
// the result: when they do not fit, the bar gets a second row just for them.

/** The measurements that decide whether the usage cards fit on the bar row. */
export interface UsageRowInput {
  /** Usable width of the bar (without the padding). */
  barWidth: number;
  /** Widths of the other visible items of the bar. */
  others: number[];
  /** Space between the bar items. */
  gap: number;
  /** Space between the cards. */
  cardGap: number;
  /** Minimum width of each card (the smallest it accepts before losing content). */
  cards: number[];
}

/** Sum of a list of widths. */
function totalWidth(widths: readonly number[]): number {
  return widths.reduce((sum, width) => sum + width, 0);
}

/** Whether all the usage cards fit on the bar row next to the other items. */
export function usageRowFits(input: UsageRowInput): boolean {
  if (input.cards.length === 0) return true;
  // One gap between each bar item: the other items plus the row of cards.
  const used = totalWidth(input.others) + input.gap * input.others.length;
  const needed = totalWidth(input.cards) + input.cardGap * (input.cards.length - 1);
  return needed <= input.barWidth - used;
}
