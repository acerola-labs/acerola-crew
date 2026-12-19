// The meters of a usage card: one per plan window, with the labels that come from the window duration. Pure functions (no DOM),
// tested through ui/usage-source.test.ts.
import { tr } from '../../../../shared/i18n.module';
import type { AccountInfo } from '../../../../shared/types.type';
import { compactDuration, FIVE_HOURS_MS, formatDuration, usageWindowView, WEEK_MS, type UsageWindowView } from '../format.module';

const MINUTE_MS = 60_000;
/** Duration in minutes of the short window of the plan. */
const FIVE_HOUR_MINUTES = 300;
/** Duration in minutes of the weekly window. */
const WEEK_MINUTES = 10080;

/** Labels of a meter, from the window duration. */
export interface WindowLabel {
  /** Label next to the bar ("5h", "Semana", "3d") and the version for narrow cards ("Sem."). */
  long: string;
  short: string;
  /** Name of the window for the screen reader and the meter title (a session-of-5-hours phrase). */
  name: string;
  /** Label of the row in the card tooltip (shorter phrase). */
  row: string;
}

/** One meter of the card: the window labels and the numbers (already taking the age of the reading into account). */
export interface UsageMeter extends WindowLabel {
  view: UsageWindowView | null;
}

/** Labels of the windows every plan has, by duration in minutes (same as Claude Code). */
const KNOWN_WINDOW_LABELS: Readonly<Record<number, () => WindowLabel>> = {
  [FIVE_HOUR_MINUTES]: () => ({ long: '5h', short: '5h', name: tr('Sessão de 5 horas'), row: tr('Sessão de 5 h') }),
  [WEEK_MINUTES]: () => ({ long: tr('Semana'), short: tr('Sem.'), name: tr('Semana'), row: tr('Semana') }),
};

/** Labels from the window duration (minutes): 300 is "5h", 10080 is "Semana"; others in hours or days ("2h", "3d"). */
export function windowLabel(minutes: number): WindowLabel {
  const known = KNOWN_WINDOW_LABELS[minutes];
  if (known) return known();
  const duration = minutes * MINUTE_MS;
  const label = compactDuration(duration);
  const name = tr('Janela de {0}', [formatDuration(duration)]);
  return { long: label, short: label, name, row: name };
}

/**
 * Meters of the card. With `windows` (Codex): only the windows the plan has, in the order of rate_limits, each with the
 * label of its duration. Without `windows` (Claude Code, old readings): 5 h and week, as always.
 */
export function usageMeters(account: Pick<AccountInfo, 'usage'>, now: number): UsageMeter[] {
  const usage = account.usage;
  if (!usage) return [];
  if (usage.windows?.length)
    return usage.windows.map((window) => ({
      ...windowLabel(window.windowMinutes),
      view: usageWindowView(
        { utilization: window.usedPercent, resetsAt: window.resetsAt },
        usage.fetchedAt,
        now,
        window.windowMinutes * MINUTE_MS,
      ),
    }));
  return [
    { ...windowLabel(FIVE_HOUR_MINUTES), view: usageWindowView(usage.fiveHour, usage.fetchedAt, now, FIVE_HOURS_MS) },
    { ...windowLabel(WEEK_MINUTES), view: usageWindowView(usage.sevenDay, usage.fetchedAt, now, WEEK_MS) },
  ];
}
