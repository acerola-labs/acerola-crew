// Types of the Codex history: the accounts, what is read from each rollout and what is cached between listings.
import type { RolloutMeta } from '../rollout/rollout.util';

/** A Codex account as the history sees it: its id and the folder the Codex reads from. */
export interface CodexHistoryAccount {
  id: string;
  /** Codex folder read by this process (in Docker, the mounted one). */
  dir: string;
}

/** Options of CodexHistory: how to list the accounts, find the open agents and read the history. */
export interface CodexHistoryOptions {
  accounts: () => readonly CodexHistoryAccount[];
  /** Main agent of the session, if it is still open in the office. */
  openAgentOf: (account: string, sessionId: string) => string | undefined;
  now?: () => number;
  maxAgeMs?: number;
  limit?: number;
}

/** What the start and the end of the rollout say about the conversation. */
export interface RolloutSummary {
  meta?: RolloutMeta;
  title?: string;
  firstAt?: number;
  lastAt?: number;
}

/** First line of the rollout, already complete. `end` = the byte right after its \n; missing = a line longer than META_MAX. */
export interface RolloutHead {
  meta?: RolloutMeta;
  end?: number;
}

/** What is remembered about a rollout file between two listings. */
export interface FileCache {
  /** Size in the previous listing: changed = resumed conversation (even with the old folder and a still mtime). */
  size: number;
  /** Classification from the 1st line: forever (the rollout only grows), kept only after the line ends. */
  head?: RolloutHead;
  /** Summary of the rest, valid while the size is `size` (the mtime invalidates nothing). */
  summary?: { size: number; value: RolloutSummary };
}

/** A rollout worth opening in a listing. */
export interface Candidate {
  account: string;
  threadId: string;
  path: string;
  dir: string;
  size: number;
  /** Main agent open in the office with this thread. */
  agentId?: string;
  /** Creation of the thread from the UUIDv7 in the name (reserves the time when the lines have no `timestamp`). */
  bornAt?: number;
}

/** A conversation that made it into the list: its rollout, what was read from it and its last activity. */
export interface Row {
  c: Candidate;
  summary: RolloutSummary;
  lastAt: number;
}
