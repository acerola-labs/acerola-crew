import type { StatsCounts, StatusMs } from './stats-keys.data';

/** Numbers shared by the whole day, a room and an account. */
export interface StatsTotals {
  ms: StatusMs;
  counts: StatsCounts;
  /** Sessions (main agents; /clear opens a new one) with time in the day. */
  sessions: number;
  /** Subagents with time in the day. */
  subagents: number;
  /** Waits for you (episodes of at least MIN_WAIT_MS). */
  waits: number;
  longestWaitMs: number;
}

/** The numbers of one room (project) in the day. */
export interface RoomDayStats extends StatsTotals {
  /** = RoomInfo.id (cwd of the project). */
  id: string;
  name: string;
}

/** The numbers of one account in the day. */
export interface AccountDayStats extends StatsTotals {
  /** = AccountInfo.id. */
  id: string;
  name: string;
  short: string;
  color: string;
}

/** The time of one hour bucket of the day, for the hours chart. */
export interface HourDayStats {
  /** Start of the bucket (epoch ms). */
  t: number;
  /** Local hour (0-23) in the time zone of the query. */
  hour: number;
  ms: StatusMs;
}

/** One long wait for the user, as the ranking shows it. */
export interface WaitDayStats {
  agentId: string;
  agentName: string;
  roomId: string;
  roomName: string;
  account: string;
  start: number;
  end: number;
  ms: number;
  /** Reason (e.g. "approve a permission"), when known. */
  reason?: string;
  /** The agent is still waiting now. */
  ongoing?: boolean;
}

/** The whole day as the panel shows it, built in the time zone of whoever asks. */
export interface DayStats {
  /** YYYY-MM-DD in the time zone `tz`. */
  day: string;
  tz: string;
  start: number;
  end: number;
  /** Last sample that entered this day. */
  updatedAt?: number;
  totals: StatsTotals & {
    /** Wall-clock time with at least one agent waiting for you (agents not summed). */
    waitWallMs: number;
  };
  /** From what made you wait most to what made you wait least. */
  rooms: RoomDayStats[];
  /** From what worked most to what worked least. */
  accounts: AccountDayStats[];
  hours: HourDayStats[];
  /** Longest waits, from the longest to the shortest (at most TOP_WAITS). */
  waits: WaitDayStats[];
}

/** 'real' = actual sessions (persisted); 'demo' = agents of the demo mode (fictitious, memory only). */
export type StatsSource = 'real' | 'demo';

/** Response of GET /api/stats?day=YYYY-MM-DD&tz=<IANA>&source=real|demo */
export interface DayStatsResponse {
  source: StatsSource;
  /** The demo mode is on (source=demo can be requested). */
  demoAvailable: boolean;
  /** Today (YYYY-MM-DD) in the time zone of the query. */
  today: string;
  serverTime: number;
  stats: DayStats;
}

/** Response of GET /api/stats/days?tz=<IANA> */
export interface StatsDaysResponse {
  tz: string;
  today: string;
  /** Days with real data (most recent first; today always appears). */
  days: string[];
  demoAvailable: boolean;
  /** Days with demo data (only while the demo is on). */
  demoDays?: string[];
}
