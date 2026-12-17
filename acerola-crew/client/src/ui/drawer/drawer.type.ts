// Types shared by the pieces of the details drawer.
import type { AccountInfo, AgentInfo, Provider, RoomInfo } from '../../../../shared/types.type';

/** What one render of the agent view derives from the selected agent. */
export interface AgentViewData {
  /** The agent to show: the live one, or the last one seen when it has left the office. */
  agent: AgentInfo;
  /** The agent as the office has it right now (undefined once it left). */
  live: AgentInfo | undefined;
  /** Server clock for this render. */
  now: number;
  account: AccountInfo | undefined;
  room: RoomInfo | undefined;
  provider: Provider;
  /** The agent runs on Codex. */
  codex: boolean;
}

/** Access to the agent the view is showing, for pieces that react to clicks later. */
export interface AgentRef {
  /** Id of the selected agent ('' when none). */
  id(): string;
  /** The last agent seen for the selection, or null. */
  agent(): AgentInfo | null;
}
