// Shapes shared by the lay-person explanations of permission requests.
import type { Activity, PlainRisk } from '../types.type';

/** What the explanation knows about the session: only to say "in the project X" and "the agent Y". Everything is optional. */
export interface ExplainContext {
  /** Name of the agent (AgentInfo.name) or title of the session. */
  agent?: string;
  /** Folder of the session's project (the hook's `cwd`). */
  project?: string;
  /** The user's home folder (os.homedir()). Without it, it is inferred from /Users/x, /home/x and C:\Users\x. */
  home?: string;
  /** Latest activities of the agent (AgentInfo.recent), from the oldest to the newest. */
  recent?: readonly Pick<Activity, 'text' | 'kind'>[];
}

/** Where a path lands, from the point of view of who approves. */
export type Zone = 'project' | 'claude' | 'codex' | 'crew' | 'temp' | 'secrets' | 'home' | 'system' | 'unknown';

/** A path in words. */
export interface Place {
  zone: Zone;
  /** With the preposition: "na pasta do projeto loja", "no caderno interno do Claude Code (~/.claude)"... */
  label: string;
  /** Without the preposition, for "copiar X para a pasta do projeto loja". */
  noun: string;
}

/** One segment of a shell command, with sudo, pipes and redirects noted. */
export interface Seg {
  /** Words of the segment, without prefixes (sudo, env, nohup...). */
  words: string[];
  /** Program (basename of the first word). */
  prog: string;
  /** Ran with sudo/doas. */
  sudo: boolean;
  /** The segment that feeds this one through a pipe (`curl … | sh`). */
  pipedFrom?: Seg;
  /** File that receives the output (`> file`). */
  redirect?: string;
  /** Append (`>>`). */
  append?: boolean;
}

/** What one command segment means to a lay person: the risk, what it does and why it has that risk. */
export interface CmdView {
  risk: PlainRisk;
  what: string;
  why: string;
}
