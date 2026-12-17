// What the Claude Code watcher keeps for each open session and for each subagent it follows.
import type { FSWatcher } from 'node:fs';
import type { RegistryEntry } from '../registry.module';
import type { ShellTracker } from '../shells.module';
import type { JournalAgent, SubagentFile, SubagentMeta } from '../subagents.module';
import type { FileTail } from '../tail.module';
import type { SpawnInfo, TranscriptState } from '../transcript.util';

/** A subagent being followed: its transcript tail, its parsed state and its meta file. */
export interface SubTracker {
  agentId: string;
  id: string;
  file: SubagentFile;
  meta?: SubagentMeta;
  tail: FileTail;
  state: TranscriptState;
}

/** An open session: its registry entry, its transcript, its subagents and the bookkeeping of what finished. */
export interface SessionTracker {
  key: string;
  accountId: string;
  dir: string;
  entry: RegistryEntry;
  sessionId: string;
  transcriptPath?: string;
  nextResolveAt: number;
  tail?: FileTail;
  state: TranscriptState;
  customTitleFile?: string;
  subs: Map<string, SubTracker>;
  /** Subagent files already seen and outside the office: known size. */
  known: Map<string, number>;
  spawns: Map<string, SpawnInfo & { owner: string }>;
  launched: Map<string, { agentId?: string; runId?: string }>;
  taskToTool: Map<string, string>;
  runToTool: Map<string, string>;
  finishedTools: Set<string>;
  finishedAgents: Set<string>;
  finishedRuns: Set<string>;
  /** Subagents resumed (SendMessage) after being concluded: earlier completion signals do not count. */
  resumed: Set<string>;
  journals: Map<string, { size: number; agents: Map<string, JournalAgent> }>;
  /** Shells (Bash/Monitor) that the main agent and this session's subagents are waiting on. */
  shells: ShellTracker;
  workflowAgents: number;
  lastSubScanAt: number;
  /** The subagents folder has already been scanned at least once. */
  scanned: boolean;
  watchers: FSWatcher[];
  /** fs.watch of the subagents/ folder already installed (it may appear after the transcript). */
  watchingSubs: boolean;
  /** When the session stopped appearing in the registry. */
  missingSince?: number;
  /** Since when the registry (of a version that writes "shell") says "idle". */
  idleSince?: number;
}
