// The shapes of the timeline (timelapse) records the server writes and the client player reads. JSON field names are part of
// the stored format: do not rename them.
//
// A day is the records of the server's local day (history.timeline_frames in the database; the route delivers one JSON
// record per line):
//   {"t":"k",...}    keyframe: the complete state (rooms, agents and accounts);
//   {"t":"d",...}    delta: only what changed since the previous record;
//   {"t":"end",...}  the server stopped (or the day reached the size limit).
// Every file starts with a keyframe and keyframes repeat every `every` ms; with no record for much longer than that, the
// server was off. Every record starts with `t` and `at` (in that order), which allows reading the time of the first and the
// last line without parsing the whole file.
//
// Only the fields the world and the interface use to draw come in, with the activity summaries already masked (the same
// exposure as /api/snapshot): no command, task or transcript detail.
import type { AppearanceParts } from '../appearance/appearance.module';
import type { AccountInfo, AccountUsage, ActivityKind, AgentKind, AgentStatus, Provider } from '../types.type';

/** The last activity of an agent, with the text cut to the size the file allows. */
export interface TimelineActivity {
  kind: ActivityKind;
  icon: string;
  text: string;
  at: number;
  tool?: string;
  error?: true;
}

/** A shell summarized (without the full command). */
export interface TimelineShell {
  id: string;
  label: string;
  startedAt: number;
  background: boolean;
  kind: 'shell' | 'monitor';
}

/** An agent as the timeline keeps it: only what the world draws. */
export interface TimelineAgent {
  id: string;
  kind: AgentKind;
  /** Absent = 'claude' (AgentInfo.provider). */
  provider?: Provider;
  parentId?: string;
  roomId: string;
  name: string;
  look: 'f' | 'm';
  role: string;
  account: string;
  status: AgentStatus;
  statusSince: number;
  startedAt: number;
  waitingFor?: string;
  activity?: TimelineActivity;
  seed: number;
  /** Parts of the edited character (see AgentInfo.parts). */
  parts?: AppearanceParts;
  background?: true;
  title?: string;
  shells?: TimelineShell[];
  /** Agent of the demo mode (id with the "demo:" prefix): the player can hide it. */
  demo?: true;
}

/** A room as the timeline keeps it. */
export interface TimelineRoom {
  id: string;
  name: string;
  path: string;
  slot: number;
  seed: number;
  createdAt: number;
  demo?: true;
}

/** An account summarized: no e-mail, organization or folder; usage without the time it was collected (it would change on every answer). */
export interface TimelineAccount {
  id: string;
  /** Absent = 'claude' (AccountInfo.provider). */
  provider?: Provider;
  short: string;
  name: string;
  color: string;
  plan?: string;
  sessions: number;
  usage?: Pick<AccountUsage, 'fiveHour' | 'sevenDay' | 'windows' | 'source' | 'noQuota'>;
  usageStatus: AccountInfo['usageStatus'];
  demo?: true;
}

/** The record that carries the complete state at an instant. */
export interface TimelineKeyframe {
  t: 'k';
  at: number;
  v: number;
  /** Interval between keyframes in force (ms). */
  every: number;
  /** First record after the server came up. */
  boot?: true;
  rooms: TimelineRoom[];
  agents: TimelineAgent[];
  accounts: TimelineAccount[];
}

/** The fields that changed; `null` = the field no longer exists. */
export type TimelinePatch<T> = { [K in keyof T]?: T[K] | null };

/** What changed between two states. A new agent comes complete; `null` = it left. */
export interface TimelineChanges {
  rooms?: [string, TimelineRoom | null][];
  agents?: [string, TimelinePatch<TimelineAgent> | null][];
  accounts?: [string, TimelineAccount | null][];
}

/** The record that carries only what changed since the previous one. */
export interface TimelineDelta extends TimelineChanges {
  t: 'd';
  at: number;
}

/** The record that says the recording stopped. */
export interface TimelineEnd {
  t: 'end';
  at: number;
  /** 'limit' = the day reached the size limit and recording stopped until the turn of the day. */
  reason?: 'stop' | 'limit';
}

/** Any record of a day file. */
export type TimelineRecord = TimelineKeyframe | TimelineDelta | TimelineEnd;

/** The complete state at an instant (what a keyframe describes). */
export interface TimelineFrame {
  rooms: Map<string, TimelineRoom>;
  agents: Map<string, TimelineAgent>;
  accounts: Map<string, TimelineAccount>;
}
