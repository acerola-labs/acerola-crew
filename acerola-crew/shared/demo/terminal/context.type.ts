// Types of the demo terminal: what every conversation builder needs to turn the activities of a fake agent into entries.
import type { Activity, AgentInfo, TerminalEntry } from '../../types.type';

/** A tool call entry of the fake terminal. */
export type ToolEntry = Extract<TerminalEntry, { kind: 'tool' }>;

/** What is known about the agent whose conversation is being built. */
export interface TerminalContext {
  agent: AgentInfo;
  history: Activity[];
  /** Project folder (for relative paths), taken from the room id. */
  root: string;
  project: string;
  /** Generic files of the project (searches, git status), in the language the project name suggests. */
  pool: readonly string[];
  /** Codex agent: tools and outputs in its own way. */
  codex: boolean;
}

/** Everything a per-kind builder needs to turn one activity into terminal entries. */
export interface EntryInput {
  activity: Activity;
  /** Position of the activity in the history. */
  index: number;
  ctx: TerminalContext;
  out: TerminalEntry[];
  /** Hash of the activity id: the source of all the made-up content. */
  seed: number;
  /** The trimmed detail of the activity, if any. */
  detail: string | undefined;
}

/** Builds the entries of one activity; false = it could not (missing detail) and the generic tool entry applies. */
export type EntryBuilder = (input: EntryInput) => boolean;
