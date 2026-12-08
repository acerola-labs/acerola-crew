// "Meu dia": what the section builders (hours, projects, waits, accounts) receive from the panel.
import type { Visible } from './daystats-status.module';
import type { TableKey } from './daystats-card.component';
import type { DayTip } from './daystats-tip.component';

/** The state and the actions of the panel that the sections read. */
export interface DaySectionEnv {
  /** Statuses currently shown in the charts. */
  visible: Visible;
  /** Tables currently shown instead of their charts. */
  tables: ReadonlySet<TableKey>;
  /** Narrow screen: fewer labels on the hour axis. */
  narrow: boolean;
  /** The tooltip the charts bind to. */
  tip: DayTip;
  /** Flips a card between chart and table. */
  toggleTable: (table: TableKey) => void;
  /** Whether an account id belongs to the Codex tool. */
  isCodexAccount: (id: string) => boolean;
}
