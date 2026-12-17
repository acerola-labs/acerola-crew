// Types of the OpenCode source: a tracked session and the event envelope.
import type { AgentStats } from '../../../../shared/types.type';

/** An OpenCode session known to the source (inside or outside the office). */
export interface Track {
  /** OpenCode sessionID. */
  id: string;
  /** Id in the Office. */
  key: string;
  directory: string;
  parentID?: string;
  /** metadata.ocgo.thread: id of a Claude Code session. */
  thread?: string;
  title?: string;
  model?: string;
  createdAt: number;
  /** Last news of the session (epoch ms): boot update or an event. */
  lastAt: number;
  running: boolean;
  inOffice: boolean;
  /** Owner key when it joined as a subagent; absent = main. */
  ownerKey?: string;
  stats: AgentStats;
  /** Tool calls in progress: call id → name. */
  calls: Map<string, string>;
}

/** One event of the server's /api/event stream. */
export interface Envelope {
  id?: string;
  type: string;
  created?: number;
  location?: { directory?: string };
  data: Record<string, unknown>;
}
