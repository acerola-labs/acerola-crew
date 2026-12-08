import type { AgentInfo } from '../types.type';
import type { StatsCounts, StatusMs } from './stats-keys.data';

/** Time and counters of one room or account inside one hour. */
export interface StatsPart {
  ms: StatusMs;
  counts: StatsCounts;
}

/** Everything recorded in one hour (aligned in UTC) of a file day. */
export interface HourBucket {
  /** Start of the hour (epoch ms, aligned in UTC). */
  t: number;
  ms: StatusMs;
  waitWallMs: number;
  counts: StatsCounts;
  rooms: Map<string, StatsPart>;
  accounts: Map<string, StatsPart>;
  /** Who was present in this hour: 'm:<sessionId>' (session) or 's:<id>' (subagent) -> [room, account]. */
  agents: Map<string, [string, string]>;
}

/** How an account is shown: full name, short label and colour. */
export interface AccountMeta {
  name: string;
  short: string;
  color: string;
}

/** One episode of waiting for you (continuous 'waiting' status of one agent). */
export interface WaitRecord {
  agentId: string;
  agentName: string;
  roomId: string;
  account: string;
  start: number;
  end: number;
  reason?: string;
  /** Still open at the last sample (in a file loaded at boot: the server stopped during the wait). */
  open?: boolean;
}

/** One hour of a day as the storage exchanges it with the service. */
export interface StatsHourFile {
  t: number;
  ms: StatusMs;
  waitWallMs: number;
  counts: StatsCounts;
  rooms: Array<[string, StatsPart]>;
  accounts: Array<[string, StatsPart]>;
  agents: Array<[string, string, string]>;
}

/**
 * A day as the storage exchanges it with the service (lists instead of objects: free-form keys become data, never prototype).
 * It was the format of the file `stats/YYYY-MM-DD.json`.
 */
export interface StatsDayFile {
  version: 1;
  day: string;
  updatedAt: number;
  hours: StatsHourFile[];
  rooms: Array<[string, string]>;
  accounts: Array<[string, AccountMeta]>;
  waits: WaitRecord[];
}

/** How the tracker refers to an agent when recording (presence key, room and account with their names). */
export interface AgentRef {
  key: string;
  room: string;
  roomName: string;
  account: string;
  accountMeta?: AccountMeta;
}

/** What the tracker observes: the agents and the names of rooms and accounts (an OfficeSnapshot works). */
export interface StatsView {
  agents: readonly AgentInfo[];
  rooms: readonly { id: string; name: string }[];
  accounts: readonly { id: string; name: string; short: string; color: string }[];
}

/** Options of the tracker. */
export interface TrackerOptions {
  /** Start of the observation (epoch ms): prompts older than this (transcript re-read at boot) are not counted. */
  startedAt: number;
}
